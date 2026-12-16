"""Synthetic fixtures for acquisition behavior only. These rows are not market observations."""

import asyncio
import json
import logging
from datetime import date, datetime, timezone

import httpx
import pytest

from offline.market_data.archive import REPORT_URLS, acquire_daily, import_export, verify_bundle
from app.modules.market.observations import DataError
from app.modules.market.provider import OGD_ENDPOINT, OGD_RESOURCE, page_records
from offline.market_data.inputs import bundle_input, daily_archive_inputs
from offline.market_data.provider import daily_pages
from offline.market_data.read_model import build_snapshot, snapshot_summary

FIXTURE_KEY = "synthetic-test-credential-67890"
DAYS = (date(2023, 1, 1), date(2023, 1, 5))
RETRIEVED = datetime(2023, 1, 6, tzinfo=timezone.utc)


def fixture_row(**changes):
    return {
        "state": "Fixture State", "district": "Fixture District", "market": "Fixture Market",
        "commodity": "Fixture Wheat", "variety": "Fixture Variety", "grade": "Fixture Grade",
        "arrival_date": "01/01/2023", "min_price": "80", "modal_price": "90.50", "max_price": "100",
        **changes,
    }


def reply(request, records, total=None, **changes):
    return httpx.Response(200, json={
        "status": "ok", "count": len(records), "total": len(records) if total is None else total,
        "offset": request.url.params.get("offset"), "limit": request.url.params.get("limit"),
        "records": records, **changes,
    })


def acquire(tmp_path, handler, **overrides):
    params = {"page_size": 2, "max_pages": 3, "sample": False, **overrides}
    return asyncio.run(acquire_daily(
        tmp_path, FIXTURE_KEY, {"state": "Fixture State", "commodity": "Fixture Wheat"},
        transport=httpx.MockTransport(handler), **params,
    ))


def stats(bundle):
    return json.loads((bundle / "quality.json").read_bytes())


def test_daily_bundle_paginates_preserves_raw_dates_filters_attribution_and_secret_boundary(tmp_path, caplog):
    offsets = []

    def respond(request):
        assert str(request.url.copy_with(query=None)) == OGD_ENDPOINT
        params = request.url.params
        assert params["api-key"] == FIXTURE_KEY and params["format"] == "json"
        assert params["filters[state.keyword]"] == "Fixture State"
        assert params["filters[commodity]"] == "Fixture Wheat"
        offsets.append(int(params["offset"]))
        if params["offset"] == "0":
            return reply(request, [fixture_row(), fixture_row(variety="Second fixture variety")], 3)
        return reply(request, [fixture_row(arrival_date="05-01-2023")], 3)

    caplog.set_level(logging.INFO)
    bundle, reused = acquire(tmp_path, respond)
    assert offsets == [0, 2] and not reused
    manifest = verify_bundle(bundle)
    assert manifest.resource_id == OGD_RESOURCE
    assert manifest.license_status == "declared_by_resource" and manifest.license_url
    assert manifest.complete and manifest.provider_total == 3
    assert [capture.rows for capture in manifest.captures] == [2, 1]
    assert all(capture.http_status == 200 for capture in manifest.captures)
    assert FIXTURE_KEY not in caplog.text
    assert all(FIXTURE_KEY not in file.read_text() for file in bundle.iterdir())
    assert "01/01/2023" in (bundle / "raw-0001.json").read_text()
    rows = [json.loads(line) for line in (bundle / "observations.jsonl").read_text().splitlines()]
    assert rows[0]["modal_price"] == "90.50" and rows[0]["price_unit"] is None
    assert rows[0]["arrival_quantity"] is None and rows[0]["arrival_unit"] is None
    assert rows[0]["currency"] == "INR" and rows[0]["source_id"] == "ogd_daily"
    assert rows[-1]["observation_date"] == "2023-01-05" and rows[-1]["raw_file"] == "raw-0002.json"
    assert rows[-1]["retrieved_at"] and rows[-1]["raw_row"] == 1
    quality = stats(bundle)
    assert quality["validated_rows"] == 3
    series = next(series for series in quality["series"] if series["observations"] == 2)
    assert series["missing_calendar_days"] == series["longest_gap_days"] == 3
    assert quality["candidate_series"] == []


def test_filtered_mismatches_and_invalid_prices_are_rejected_without_losing_raw_rows(tmp_path):
    rows = [fixture_row(), fixture_row(state="Unrequested State"), fixture_row(modal_price="0"),
            fixture_row(max_price="81"), fixture_row(arrival_date="bad date")]
    bundle, _ = acquire(tmp_path, lambda request: reply(request, rows), page_size=len(rows))
    quality = stats(bundle)
    assert quality["received_rows"] == 5 and quality["validated_rows"] == 1
    assert quality["rejected_rows"] == {
        "Observation outside the requested filters.": 1, "Invalid price value.": 1,
        "Inconsistent price order.": 1, "Invalid observation date.": 1,
    }
    assert len(json.loads((bundle / "raw-0001.json").read_bytes())["records"]) == 5


def test_repeat_capture_preserves_first_manifest_and_rejects_tampering(tmp_path):
    respond = lambda request: reply(request, [fixture_row()], 90)
    first, reused = acquire(tmp_path, respond, sample=True)
    assert not reused
    manifest_bytes = (first / "manifest.json").read_bytes()
    second, reused = acquire(tmp_path, respond, sample=True)
    assert second == first and reused
    assert verify_bundle(second).complete is False
    assert (second / "manifest.json").read_bytes() == manifest_bytes
    with (second / "raw-0001.json").open("ab") as handle:
        handle.write(b" ")
    with pytest.raises(DataError, match="checksum or file length"):
        verify_bundle(second)
    with pytest.raises(DataError, match="checksum or file length"):
        acquire(tmp_path, respond, sample=True)


def test_missing_credentials_fail_before_network():
    async def load():
        return [page async for page in daily_pages(
            "", {}, page_size=10, max_pages=1, sample=True,
            transport=httpx.MockTransport(lambda request: pytest.fail("Unexpected provider request")),
        )]

    with pytest.raises(DataError, match="owner-controlled"):
        asyncio.run(load())


def test_timeout_and_rate_limit_retry_with_server_delay(tmp_path):
    waits = []
    calls = 0

    async def pause(value):
        waits.append(value)

    def respond(request):
        nonlocal calls
        calls += 1
        if calls == 1:
            raise httpx.ReadTimeout("private detail " + FIXTURE_KEY, request=request)
        if calls == 2:
            return httpx.Response(429, headers={"Retry-After": "3"}, text=FIXTURE_KEY)
        return reply(request, [fixture_row()])

    bundle, _ = acquire(tmp_path, respond, pause=pause)
    assert waits == [1, 3] and calls == 3
    assert stats(bundle)["validated_rows"] == 1


@pytest.mark.parametrize(("response", "message"), [
    (lambda r: httpx.Response(429, headers={"Retry-After": "120"}), "longer retry delay"),
    (lambda r: httpx.Response(401, text=FIXTURE_KEY), "HTTP 401"),
    (lambda r: httpx.Response(302, headers={"location": "https://untrusted.example.test/"}), "HTTP 302"),
    (lambda r: httpx.Response(200, text="<html>Fixture</html>"), "JSON provider response"),
    (lambda r: httpx.Response(200, content=b"{", headers={"content-type": "application/json"}), "Invalid provider JSON"),
    (lambda r: reply(r, [], total=1), "ended before"),
    (lambda r: reply(r, [fixture_row()], offset="99"), "pagination metadata"),
    (lambda r: reply(r, [fixture_row()], message=FIXTURE_KEY), "echoed credentials"),
    (lambda r: httpx.Response(200, content=b" " * (1024 * 1024 + 1), headers={"content-type": "application/json"}), "byte limit"),
])
def test_invalid_provider_responses_leave_no_completed_or_partial_bundle(tmp_path, response, message):
    with pytest.raises(DataError, match=message) as error:
        acquire(tmp_path, response)
    assert FIXTURE_KEY not in str(error.value)
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("bad_page", ["changed-total", "repeated-rows", "insufficient-page-limit"])
def test_incomplete_or_unstable_paginated_result_is_not_published(tmp_path, bad_page):
    def respond(request):
        if request.url.params["offset"] == "0":
            return reply(request, [fixture_row(), fixture_row(variety="Second fixture")], 4)
        if bad_page == "changed-total":
            return reply(request, [fixture_row(arrival_date="05-01-2023")], 3)
        return reply(request, [fixture_row(), fixture_row(variety="Second fixture")], 4)

    with pytest.raises(DataError, match="total changed|repeated an entire page|Page limit reached"):
        acquire(tmp_path, respond, max_pages=1 if bad_page == "insufficient-page-limit" else 2)
    assert not list(tmp_path.iterdir())


def test_size_and_scope_of_explicit_sample(tmp_path):
    def respond(request):
        return reply(request, [fixture_row()], total=5002)

    bundle, _ = acquire(tmp_path, respond, sample=True)
    info = verify_bundle(bundle)
    assert len(info.captures) == 1 and info.provider_total == 5002 and not info.complete


def test_body_redaction_checks_decoded_values_as_well_as_raw_bytes():
    escaped = b"".join(f"\\u{ord(char):04x}".encode() for char in FIXTURE_KEY)
    body = b'{"status":"ok","records":[],"count":0,"offset":0,"limit":2,"total":0,"message":"' + escaped + b'"}'
    assert FIXTURE_KEY.encode() not in body
    with pytest.raises(DataError, match="echoed credentials"):
        page_records(body, 0, 2, key=FIXTURE_KEY)


def test_export_preserves_raw_bytes_series_and_measurements_and_does_not_fill_gaps(tmp_path):
    export = tmp_path / "fixture.csv"
    header = ("State,District,Market,Commodity,Variety,Grade,Arrival Date,Minimum Price (Rs./Quintal),"
              "Modal Price (Rs./Quintal),Maximum Price (Rs./Quintal),Arrivals,Arrival Unit\n")
    row = "Demo,District,Mandi,Paddy,Named,FAQ,01-01-2023,10,12,14,0,tonne\n"
    export.write_text(header + row + row + row.replace(",12,", ",13,") +
                      row.replace("01-01-2023", "05-01-2023") +
                      row.replace("Paddy", "Rice").replace("Named", "Other"))
    bundle, reused = import_export(tmp_path / "bundles", export, report_url=sorted(REPORT_URLS)[0],
                                   first=DAYS[0], last=DAYS[1], retrieved_at=RETRIEVED, filters={})
    assert not reused and (bundle / "raw-0001.csv").read_bytes() == export.read_bytes()
    manifest = verify_bundle(bundle)
    assert manifest.source_id == "agmarknet_export" and manifest.captures[0].http_status is None
    assert manifest.license_status == "export_terms_need_review"
    assert manifest.license_url == "https://agmarknet.gov.in/websitepolicy"
    quality = stats(bundle)
    assert quality["validated_rows"] == 5 and len(quality["series"]) == 2
    assert quality["duplicate_rows"] == 1 and quality["conflicting_series_dates"] == 1
    assert quality["series"][0]["missing_calendar_days"] == 3
    row = json.loads((bundle / "observations.jsonl").read_text().splitlines()[0])
    assert row["price_unit"] == "quintal" and row["arrival_quantity"] == "0" and row["arrival_unit"] == "tonne"
    assert row["observation_date"] == "2023-01-01" and row["raw_row"] == 1


def test_modal_header_alone_does_not_verify_the_export_triplet(tmp_path):
    export = tmp_path / "partial-unit.csv"
    export.write_text("State,District,Market,Commodity,Variety,Grade,Arrival Date,Min Price,Modal Price (Rs./Quintal),Max Price\n"
                      "Demo,District,Mandi,Paddy,Named,FAQ,01-01-2023,10,12,14\n")
    bundle, _ = import_export(tmp_path / "raw", export, report_url=sorted(REPORT_URLS)[0],
                              first=DAYS[0], last=DAYS[1], retrieved_at=RETRIEVED, filters={})
    snapshot, _ = build_snapshot([bundle_input(bundle)], tmp_path / "snapshot", built_at=RETRIEVED)
    assert stats(bundle)["missing_fields"]["price_unit"] == 1
    assert snapshot_summary(snapshot)["series_eligibility"]["historical_visualization"] == 0


def test_conflicting_export_headers_are_not_compared_or_converted(tmp_path):
    export = tmp_path / "mixed-unit.csv"
    export.write_text("State,District,Market,Commodity,Arrival Date,Min Price (Rs./kg),Modal Price (Rs./Quintal),Max Price\n"
                      "Demo,District,Mandi,Paddy,01-01-2023,10,12,14\n")
    with pytest.raises(DataError, match="no validated observations"):
        import_export(tmp_path / "raw", export, report_url=sorted(REPORT_URLS)[0], first=DAYS[0], last=DAYS[1],
                      retrieved_at=RETRIEVED, filters={})


def test_prospective_archive_replay_keeps_revisions_and_is_idempotent(tmp_path):
    raw = tmp_path / "raw"
    original, _ = acquire(raw, lambda request: reply(request, [fixture_row()]))
    (raw / ".receiving-interrupted").mkdir()
    renewed = fixture_row(modal_price="94")
    newer, _ = acquire(raw, lambda request: reply(request, [renewed, fixture_row(arrival_date="05-01-2023")]))
    first, _ = build_snapshot(daily_archive_inputs(raw), tmp_path / "first", built_at=RETRIEVED)
    second, _ = build_snapshot([bundle_input(newer), *daily_archive_inputs(raw), bundle_input(original)],
                               tmp_path / "second", built_at=RETRIEVED)
    assert first.read_bytes() == second.read_bytes()
    assert build_snapshot(daily_archive_inputs(raw), tmp_path / "first", built_at=RETRIEVED) == (first, True)
    summary = snapshot_summary(first)
    assert summary["market_prices"] == 1 and summary["source_records"] == 3
    assert summary["findings"]["conflict"] == 2
    manifest_path = newer / "manifest.json"
    updated = json.loads(manifest_path.read_bytes())
    updated["captures"][0]["retrieved_at"] = RETRIEVED.isoformat()
    manifest_path.write_text(json.dumps(updated))
    with pytest.raises(DataError, match="timestamps"):
        list(daily_archive_inputs(raw))


def test_export_rejects_invented_origin_and_malformed_columns(tmp_path):
    export = tmp_path / "fixture.csv"
    export.write_text("unknown,columns\n12,3\n")
    kwargs = {"first": DAYS[0], "last": DAYS[1], "retrieved_at": RETRIEVED, "filters": {}}
    for url, message in [("https://example.test/fake", "supported official report"), (sorted(REPORT_URLS)[0], "missing the official observation columns")]:
        with pytest.raises(DataError, match=message):
            import_export(tmp_path / "bundles", export, report_url=url, **kwargs)
    assert not (tmp_path / "bundles").exists()


def test_bundle_rejects_symbolic_links_even_when_target_bytes_match(tmp_path):
    bundle, _ = acquire(tmp_path, lambda r: reply(r, [fixture_row()]))
    file = bundle / "raw-0001.json"
    spare = tmp_path / "outside.json"
    spare.write_bytes(file.read_bytes())
    file.unlink()
    file.symlink_to(spare)
    with pytest.raises(DataError, match="checksum or file length"):
        verify_bundle(bundle)


def test_rejects_a_credential_copied_into_filter_metadata(tmp_path):
    async def load():
        return [page async for page in daily_pages(
            FIXTURE_KEY, {"state": FIXTURE_KEY}, page_size=10, max_pages=1, sample=True,
            transport=httpx.MockTransport(lambda request: pytest.fail("Unexpected provider request")),
        )]

    with pytest.raises(DataError, match="filters must not contain") as error:
        asyncio.run(load())
    assert FIXTURE_KEY not in str(error.value)


def test_replays_reporting_history_to_find_only_complete_series_ready_for_later_evaluation(tmp_path):
    from datetime import timedelta

    export = tmp_path / "fixture.csv"
    start = date(2020, 1, 1)
    end = start + timedelta(days=730)
    with export.open("w", encoding="utf-8") as file:
        file.write("State,District,Market,Commodity,Variety,Grade,Arrival Date,Modal Price,Price Unit\n")
        for day in range(0, 731, 2):
            value = (start + timedelta(days=day)).isoformat()
            file.write(f"Demo,District,Mandi,Paddy,Verified cultivar,FAQ,{value},12,quintal\n")
            file.write(f"Demo,District,Mandi,Rice,Other,FAQ,{value},12,quintal\n")
    bundle, _ = import_export(tmp_path / "bundles", export, report_url=sorted(REPORT_URLS)[0],
                              first=start, last=end, retrieved_at=RETRIEVED, filters={})
    quality = stats(bundle)
    assert [series["commodity"] for series in quality["candidate_series"]] == ["paddy"]
    assert all(row["longest_gap_days"] == 1 and row["reporting_days"] == 366 for row in quality["series"])
