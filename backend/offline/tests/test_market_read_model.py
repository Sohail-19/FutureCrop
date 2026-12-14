"""Synthetic parser and storage fixtures. These values are never part of a production snapshot."""

import csv
import hashlib
import json
import sqlite3
from contextlib import closing
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest

from offline.market_data import inputs
from offline.market_data.archive import REPORT_URLS, import_export
from app.modules.market.normalization import canonical
from app.modules.market.observations import DataError, RowLocation, normalize_record
from app.modules.market.sources import DMI_PRICE, Source
from offline.market_data.inputs import bundle_input, legacy_input
from offline.market_data.read_model import build_snapshot, open_snapshot, snapshot_summary, verify_snapshot
from offline.market_data.series import coverage

STAMP = datetime(2025, 2, 1, tzinfo=timezone.utc)
TEST_SOURCE = Source("test_provider", DMI_PRICE, None, None, "Test fixture", "test", "hold", "hold", "hold", "hold",
                     {"retrieved_at": STAMP.isoformat(), "files": []})


def fixture_row(**changes):
    return {
        "State": " Orissa ", "District": "Fixture District", "Market": "Fixture Mandi", "Commodity": "Soyabean",
        "Variety": "Fixture Variety", "Grade": "Fixture Grade", "Arrival_Date": "01/01/2023",
        "Min Price": "8", "Max Price": "12", "Modal Price": "10", "Price Unit": "kg", "Currency": "INR",
        "Arrivals": "0", "Arrival Unit": "tonne", **changes,
    }


def record(number=1, **changes):
    return normalize_record(fixture_row(**changes), RowLocation("agmarknet_export", STAMP, "test.csv", number))


def write_csv(path, header, entries):
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=header)
        writer.writeheader()
        writer.writerows(entries)


def test_legacy_reuses_only_pinned_genuine_file(tmp_path, monkeypatch):
    path = tmp_path / "genuine.csv"
    header = inputs.LEGACY_HEADER
    genuine = {key: fixture_row(Arrival_Date="27-07-2023")[key] for key in header}
    write_csv(path, header, [genuine])
    monkeypatch.setattr(inputs, "LEGACY_SHA256", hashlib.sha256(path.read_bytes()).hexdigest())
    source, observations = legacy_input(path)
    row, = observations
    assert source.public_display == "hold" and source.redistribution == "hold"
    assert source.manifest["retrieved_at"] is None
    assert row.observation.modal_price == 10 and row.observation.price_unit is None and row.currency is None
    assert row.observation.retrieved_at is None
    mixed = tmp_path / "mixed.csv"
    write_csv(mixed, [*header, "is_synth"], [{**genuine, "is_synth": 1}])
    with pytest.raises(DataError, match="verified original CSV"):
        legacy_input(mixed)
    with sqlite3.connect(tmp_path / "test.db") as db:
        db.execute("CREATE TABLE synthetic (price INTEGER)")
    with pytest.raises(DataError, match="official CSV"):
        legacy_input(tmp_path / "test.db")


def test_report_replay_preserves_raw_lineage_and_rejects_bad_rows(tmp_path):
    path = tmp_path / "historical.csv"
    heading_map = {"Min Price": "Min Price (Rs./Quintal)", "Max Price": "Max Price (Rs./Quintal)",
                   "Modal Price": "Modal Price (Rs./Quintal)"}
    rows = [{heading_map.get(key, key): value for key, value in fixture_row(**changes).items()
             if key not in {"Currency", "Price Unit"}}
            for changes in ({}, {"Modal Price": "0"}, {"Arrival_Date": "05/02/2023"})]
    write_csv(path, list(rows[0]), rows)
    bundle, _ = import_export(tmp_path / "raw", path, report_url=sorted(REPORT_URLS)[0], first=date(2023, 1, 1),
                              last=date(2023, 1, 3), retrieved_at=STAMP, filters={"commodity": "Soyabean"})
    source, observations = bundle_input(bundle)
    valid, invalid, outside = observations
    assert source.manifest["files"][0]["sha256"] == hashlib.sha256(path.read_bytes()).hexdigest()
    assert source.manifest["bundle_id"] == bundle.name
    assert source.redistribution == "review_export"
    assert valid.number == 1 and valid.currency == "INR" and valid.observation.price_unit == "quintal"
    assert valid.labels["Modal Price (Rs./Quintal)"] == "10"
    assert invalid.issue == "Invalid price value."
    assert outside.issue == "Observation date outside the source range."


def test_canonical_dimensions_units_and_price_definitions():
    normal = canonical(TEST_SOURCE, record())
    alias = canonical(TEST_SOURCE, record(State="odisha", Commodity="Soybean", **{
        "Price Unit": "quintal", "Modal Price": "1000", "Min Price": "800", "Max Price": "1200",
    }))
    assert alias == normal
    assert normal[0][1:] == ("odisha", "fixture district")
    assert normal[-1] == ("800", "1000", "1200", "0", "tonne")
    assert canonical(TEST_SOURCE, record(**{"Price Unit": "tonne"}))[-1][:3] == ("0.8", "1", "1.2")
    for changes in ({"Market": "Fixture Mandi Rural"}, {"District": "Second District"},
                    {"Market ID": "77"}, {"Variety": "Second"}, {"Variety": ""}, {"Grade": "Other"},
                    {"Price Unit": "piece"}, {"Price Unit": ""}):
        assert canonical(TEST_SOURCE, record(**changes))[-2][0] != normal[-2][0]
    paddy = canonical(TEST_SOURCE, record(Commodity="Paddy"))
    rice = canonical(TEST_SOURCE, record(Commodity="Rice"))
    assert paddy[-2][0] != rice[-2][0]
    other_source = replace(TEST_SOURCE, price_definition="fixture_aggregate")
    assert canonical(other_source, record())[-2][0] != normal[-2][0]


@pytest.mark.parametrize(("values", "issue"), [
    ({"Arrival_Date": "31/02/2023"}, "Invalid observation date."),
    ({"Min Price": "-1"}, "Invalid price value."),
    ({"Max Price": "9"}, "Inconsistent price order."),
    ({"Modal Price": ""}, "Missing modal price."),
    ({"Market": ""}, "Missing market or commodity identity."),
    ({"Currency": "USD"}, "Unsupported currency."),
])
def test_rejects_invalid_inputs_without_an_observation(values, issue):
    row = record(**values)
    assert row.issue == issue and row.observation is None


def test_pipeline_quarantines_conflicts_and_keeps_all_duplicate_provenance(tmp_path):
    mirrored = replace(TEST_SOURCE, manifest={**TEST_SOURCE.manifest, "fixture_capture": 2})
    storage, reused = build_snapshot([
        (TEST_SOURCE, [record(), record(2, Arrival_Date="02/01/2023"), record(3, Arrival_Date="invalid"),
                       record(4, Arrival_Date="04/01/2023", **{"Price Unit": "piece"})]),
        (mirrored, [record(), record(2, Arrival_Date="02/01/2023", **{"Modal Price": "11"})]),
    ], tmp_path, built_at=STAMP)
    assert not reused
    summary = snapshot_summary(storage)
    assert summary["source_records"] == 6 and summary["market_prices"] == 2
    assert summary["findings"] == {"conflict": 2, "duplicate": 1, "invalid": 1, "unsupported_conversion": 1}
    with closing(open_snapshot(storage)) as db:
        assert db.execute("SELECT count(*) FROM observation_provenance WHERE observed_on='2023-01-01'").fetchone() == (2,)
        assert db.execute("SELECT count(*) FROM market_prices WHERE observed_on='2023-01-02'").fetchone() == (0,)
        assert db.execute("SELECT count(*) FROM market_prices WHERE arrival_quantity='0'").fetchone() == (2,)
        assert db.execute("SELECT code FROM quality_findings JOIN source_records ON source_records.id=source_record_id "
                          "WHERE observed_on='2023-01-02'").fetchall() == [("conflict",), ("conflict",)]
        result = json.loads(db.execute("SELECT statistics FROM series_coverage WHERE observations=1 "
                                       "AND first_date='2023-01-01'").fetchone()[0])
        assert result["conflict_dates"] == 1 and result["duplicates"] == 1
        with pytest.raises(sqlite3.OperationalError, match="readonly"):
            db.execute("DELETE FROM series")


def test_schema_indexes_integrity_and_repeatable_atomic_construction(tmp_path):
    mirrored = replace(TEST_SOURCE, manifest={**TEST_SOURCE.manifest, "fixture_capture": 2})
    a, b = (TEST_SOURCE, [record()]), (mirrored, [record()])
    first, reused = build_snapshot([a, b], tmp_path / "first", built_at=STAMP)
    assert not reused
    second, reused = build_snapshot([b, b, a], tmp_path / "second", built_at=STAMP)
    assert first.name == second.name and not reused
    assert first.read_bytes() == second.read_bytes()
    assert build_snapshot([b, a], tmp_path / "first") == (first, True)
    assert verify_snapshot(first) == first.stem
    with closing(open_snapshot(first)) as db:
        assert db.execute("PRAGMA user_version").fetchone() == (1,)
        names = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'index'")}
        assert {"locations_state_district", "locations_district", "markets_location_name", "commodities_name",
                "series_market_commodity_variety_grade", "series_variety_grade", "market_prices_date"} <= names
    def broken():
        yield record()
        raise DataError("Fixture interruption.")
    with pytest.raises(DataError, match="interruption"):
        build_snapshot([(TEST_SOURCE, broken())], tmp_path / "first")
    assert list((tmp_path / "first").iterdir()) == [first]
    assert first.read_bytes() == second.read_bytes()


def test_coverage_tracks_gaps_variability_seasons_and_chronological_holdout():
    dates = [date(2021, 1, 1), date(2021, 1, 4), date(2021, 1, 5)]
    sample = coverage(dates, [Decimal(4), Decimal(5), Decimal(6)], duplicates=2, conflicts=0,
                      verified_unit=True, identified=True, as_of=dates[-1])
    assert sample["missing_calendar_days"] == sample["longest_gap_days"] == 2
    assert sample["verified_market_closures"] == 0 and sample["reporting_fraction"] == .6
    assert sample["median_modal"] == "5" and sample["latest_display"]
    assert not sample["historical_visualization"] and not sample["forecast_evaluation"]
    days = [date(2020, 1, 1) + timedelta(days=i) for i in range(1_200) if i % 5]
    prices = [Decimal(1_000 + i % 3) for i in range(len(days))]
    prices[-1] = Decimal(100_000)
    args = dict(duplicates=0, conflicts=0, verified_unit=True, identified=True, as_of=days[-1])
    dense = coverage(days, prices, **args)
    assert dense["historical_visualization"] and dense["seasonal_analysis"] and dense["forecast_evaluation"]
    assert dense["test_observations"] == 144 and dense["outlier_dates"] == [days[-1].isoformat()]
    assert not coverage(days, prices, **{**args, "identified": False})["forecast_evaluation"]
    assert not coverage(days, prices, **{**args, "verified_unit": False})["historical_visualization"]
    assert not coverage(days, prices, **{**args, "conflicts": 1})["forecast_evaluation"]


def test_snapshot_never_copies_unrecognized_fields_or_credential_like_labels(tmp_path):
    sentinel = "fixture-credential-marker-456"
    valid = record(**{"access_token": sentinel})
    invalid = record(2, Market=f"https://fixture.invalid/?api-key={sentinel}")
    db, _ = build_snapshot([(TEST_SOURCE, [valid, invalid])], tmp_path)
    assert sentinel.encode() not in db.read_bytes()
    assert snapshot_summary(db)["findings"] == {"invalid": 1}


def test_ceda_documented_market_capture_and_scope_validation(tmp_path):
    from offline.market_data.ceda import ceda_input

    scope = {"commodity_id": 1, "state_id": 3, "district_id": 104, "from_date": "2020-01-01",
             "to_date": "2024-04-01", "retrieved_at": STAMP.isoformat()}
    price = {"date": "2020-02-01", "commodity_id": 1, "census_state_id": 3, "census_district_id": 104,
             "market_id": 255, "min_price": 800.5, "modal_price": 1000, "max_price": 1200}
    files = {
        "capture.json": scope,
        "commodities.json": {"commodities": [{"id": 1, "name": "Fixture Wheat"}]},
        "geographies.json": {"geographies": [{"state_id": 3, "state_name": "Fixture State",
                                               "districts": [{"district_id": 104, "district_name": "Fixture District"}]}]},
        "markets.json": {"data": [{"census_state_id": 3, "census_district_id": 104, "market_name": "Fixture Mandi",
                                   "market_id": 255}]},
        "prices.json": {"data": [price, {**price, "market_id": 0}, {**price, "commodity_id": True},
                                 {**price, "date": "2025-02-01"}, {**price, "modal_price": -500}],
                        "access_token": "fixture-capture-must-not-copy-credential"},
    }
    for name, body in files.items():
        (tmp_path / name).write_text(json.dumps(body), encoding="utf-8")
    source, observations = ceda_input(tmp_path)
    valid, zero, invalid_id, outside, invalid_value = observations
    assert source.kind == "ceda_api" and source.price_definition != DMI_PRICE
    assert source.redistribution == "confirm_standalone_redistribution"
    assert valid.labels["commodity_id"] == 1 and valid.labels["census_district_id"] == 104
    assert valid.currency is None and valid.observation.price_unit is None
    assert valid.observation.variety is None and valid.observation.grade is None
    assert canonical(source, valid)[2][-1] == "1"
    assert zero.issue == invalid_id.issue == "CEDA price record outside the resolved market scope."
    assert outside.issue == "Observation date outside the source range."
    assert invalid_value.issue == "Invalid price value."
    snapshot, _ = build_snapshot([ceda_input(tmp_path)], tmp_path / "store")
    assert b"fixture-capture-must-not-copy-credential" not in snapshot.read_bytes()
    assert snapshot_summary(snapshot)["market_prices"] == 1
    files["markets.json"]["data"].append(files["markets.json"]["data"][0])
    (tmp_path / "markets.json").write_text(json.dumps(files["markets.json"]), encoding="utf-8")
    with pytest.raises(DataError, match="market identifiers"):
        ceda_input(tmp_path)


def test_daily_replay_rechecks_ranges_and_does_not_persist_envelope_metadata(tmp_path):
    import asyncio

    import httpx

    from offline.market_data.archive import acquire_daily

    sentinel = "fixture-chaff-value-with-no-need-to-store"
    row = fixture_row(**{"Price Unit": "", "Currency": ""})
    def respond(request):
        return httpx.Response(200, json={
            "status": "ok", "count": 2, "total": 10, "offset": request.url.params["offset"],
            "limit": request.url.params["limit"], "records": [
                {**row, "unrecognized_metadata": sentinel}, {**row, "Arrival_Date": "01/01/2099"},
            ],
        })
    bundle, _ = asyncio.run(acquire_daily(tmp_path / "raw", "fixture-provider-access-token", {}, page_size=2,
                                         max_pages=1, sample=True, transport=httpx.MockTransport(respond)))
    source, rows = bundle_input(bundle)
    valid, future = rows
    assert valid.currency == "INR" and valid.observation.price_unit is None and "unrecognized_metadata" not in valid.labels
    assert future.issue == "Observation date outside the source range."
    assert source.manifest["parameters"] == {"page_size": 2, "sample": True}
    snapshot, _ = build_snapshot([bundle_input(bundle)], tmp_path / "store")
    assert sentinel.encode() not in snapshot.read_bytes()
