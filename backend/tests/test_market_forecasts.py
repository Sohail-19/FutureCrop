"""Market forecasting tests with explicitly synthetic, offline SQLite fixtures."""

import hashlib
from dataclasses import replace
from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.config import Settings
from app.factory import create_app
from app.modules.market.forecast_schemas import (
    Calibration, Evaluation, ForecastModel, RegistryDocument, ReleaseReview, ReportTiming, SafePointArtifact,
)
from app.modules.market.forecasts import ForecastRegistry, ForecastService, artifact_digest
from app.modules.market.observations import INDIA, RowLocation, normalize_record, stable_json
from app.modules.market.repository import MarketRepository
from app.modules.market.schemas import SeriesQuery
from app.modules.market.sources import DAILY_SOURCE
from offline.market_data.read_model import build_snapshot
from offline.market_forecasting.model_registry import stage_review, write_document

NOW = datetime(2026, 12, 14, tzinfo=INDIA)
BASE = "/api/v1/market"
LOCAL = {"base_url": "http://127.0.0.1", "client": ("127.0.0.1", 48000)}
ORIGIN = "https://futurecrop.example.test"
COSTS = {"quantity_quintals": "10", "storage_inr": "500", "transport_inr": "200", "handling_inr": "100",
         "loss_percent": "5"}


def ago(days):
    return NOW.date() - timedelta(days=days)


def make_snapshot(path, observations, *, unit="quintal", source=DAILY_SOURCE, production=True):
    source = replace(source, manifest={"retrieved_at": NOW.isoformat(), "synthetic_test_fixture": True,
                                      "fixture_days": [day.isoformat() for day, _ in observations]})
    records = [normalize_record({
        "state": "Maharashtra", "district": "Fixture District", "market": "Fixture Market",
        "commodity": "Onion", "variety": "Fixture Variety", "grade": "FAQ", "arrival_date": date.isoformat(),
        "min_price": str(price), "modal_price": str(price), "max_price": str(price), "price_unit": unit,
    }, RowLocation(source.kind, NOW, "fixture.csv", i), currency="INR")
        for i, (date, price) in enumerate(observations, 1)]
    snapshot, *_ = build_snapshot([(source, records)], path, built_at=NOW)
    return Settings(
        _env_file=None, environment="production" if production else "development", cors_origins=(ORIGIN,),
        market_snapshot_path=snapshot, market_snapshot_sha256=hashlib.sha256(snapshot.read_bytes()).hexdigest(),
    )


def registry_settings(settings, tmp_path, models):
    data = stable_json(RegistryDocument(models=models).model_dump(mode="json"))
    registry = tmp_path / "forecast-fixture.json"
    registry.write_bytes(data)
    return settings.model_copy(update={"market_forecast_registry_path": registry,
                                       "market_forecast_registry_sha256": hashlib.sha256(data).hexdigest()})


@pytest.fixture
def evidence(tmp_path, monkeypatch):
    monkeypatch.setattr(ForecastService, "_origin", staticmethod(lambda now: NOW))
    settings = make_snapshot(tmp_path, [(ago(1), 2000)] + [(ago(day), 2600) for day in range(2, 8)])
    repo = MarketRepository(settings)
    assert repo.state == "public"
    series, = repo.discover(SeriesQuery()).records
    snapshot_version = repo.metadata.dataset_version
    repo.close()
    artifact = SafePointArtifact(model_id="a" * 64, series_id=series.series.series_id,
                                 dataset_version="b" * 64, horizon_days=3, method="trailing_mean_7")
    evaluation = Evaluation(test_count=40, test_first_origin=ago(45), test_last_target=ago(10),
                            mae="100", rmse="120", reference_baseline="last_observed", reference_mae="110",
                            best_naive_mae="100", fit_median="2450", material_shift=False)
    calibration = Calibration(count=35, tuning_last_target=ago(51), first_origin=ago(50), last_target=ago(46),
                              nominal_coverage=".80", radius="100", independent_coverage=".85",
                              independent_count=40, mean_width="200")
    timings = [ReportTiming(date=ago(day), first_published_at=datetime.combine(ago(day), time(17), INDIA),
                            version_published_at=datetime.combine(ago(day), time(18), INDIA)) for day in range(1, 8)]
    release = ReleaseReview(
        approval_id="synthetic-test-only", approved_at=NOW - timedelta(hours=1), snapshot_version=snapshot_version,
        snapshot_sha256=settings.market_snapshot_sha256, publication_evidence_sha256="c" * 64,
        independent_evaluation_reviewed=True, public_data_and_model_rights_confirmed=True, interval_approved=True,
        timings=timings, artifact=artifact, artifact_sha256=artifact_digest(artifact),
    )
    model = ForecastModel(
        model_id=artifact.model_id, version="d" * 64, model_type="moving_average", model_name=artifact.method,
        series=series.series, horizon_days=3, training_first_date=ago(120), training_last_date=ago(60),
        latest_evaluated_observation=ago(8), dataset_version=artifact.dataset_version,
        dataset_sha256=settings.market_snapshot_sha256, research_artifact_sha256="e" * 64,
        source_eligibility="official_source_review_required", evaluation=evaluation, calibration=calibration,
        release=release,
    )
    return settings, model, {"series_id": series.series.series_id, "horizon_days": 3}


def keys(response):
    return {item["key"].split(".")[-1] for item in response["reasons"]}


def test_prediction_and_readiness_contract(evidence, tmp_path):
    settings, model, params = evidence
    with TestClient(create_app(registry_settings(settings, tmp_path, [model])), **LOCAL) as client:
        response = client.get(BASE + "/forecast", params=params)
        price = response.json()
        assert response.status_code == 200 and response.headers["Cache-Control"] == "no-store"
        assert price["status"] == "available" and price["origin"].endswith("+05:30")
        assert price["target_date"] == (NOW.date() + timedelta(days=3)).isoformat()
        assert price["latest_observation"]["date"] == ago(1).isoformat()
        assert price["latest_observation"]["max_age_days"] == 4
        assert price["latest_observation"]["first_published_at"] < price["latest_observation"]["version_published_at"]
        assert Decimal(price["predicted_modal_price"]) == (Decimal(2000) + 6 * 2600) / 7
        assert price["currency"] == "INR" and price["price_unit"] == "quintal"
        assert price["evaluation"]["best_naive_mae"] == "100"
        assert price["sources"][0]["public_display"] == "approved_snapshot"
        assert Decimal(price["interval"]["upper"]) - Decimal(price["interval"]["lower"]) == 200
        assert price["interval"]["independent_coverage"] == "0.85"
        status = client.get(BASE + "/forecast/status", params=params).json()
        assert status["evaluated_models"] == status["currently_forecastable_models"] == 1
        assert status["models"][0]["artifact_sha256"] == model.release.artifact_sha256
        assert "synthetic-test-only" not in response.text and str(tmp_path) not in response.text
        assert client.get(BASE + "/status").json()["status"] == "partial"


def test_invalid_registry_and_typed_query_fail_closed(evidence, tmp_path):
    settings, model, params = evidence
    with pytest.raises(ValidationError, match="repeats"):
        RegistryDocument(models=[model, model])
    with pytest.raises(ValidationError, match="overlaps"):
        ForecastModel.model_validate({**model.model_dump(), "training_last_date": ago(20)})
    configured = registry_settings(settings, tmp_path, [model])
    configured.market_forecast_registry_path.write_text('{}')
    assert ForecastRegistry.load(configured).status == "invalid"
    with TestClient(create_app(configured), **LOCAL) as client:
        assert keys(client.get(BASE + "/forecast", params=params).json()) == {"registry_invalid"}
        assert keys(client.get(BASE + "/forecast", params={**params, "horizon_days": 2}).json()) == {"unsupported_horizon"}
        error = client.get(BASE + "/forecast", params={**params, "series_id": "INVALID-TEST-VALUE"})
        assert error.status_code == 422 and error.headers["X-Request-ID"] == error.json()["error"]["request_id"]
        assert "INVALID-TEST-VALUE" not in error.text
        assert client.get("/health/ready").status_code == 200


@pytest.mark.parametrize(("edit", "reason"), [
    ("artifact_digest", "artifact_integrity_failed"), ("artifact_horizon", "artifact_integrity_failed"),
    ("wrong_identity", "incompatible_series"), ("missing_unit", "incompatible_series"),
    ("wrong_snapshot", "snapshot_unavailable"), ("old_evaluation", "evaluation_unavailable"),
    ("weak_baseline", "baseline_underperformance"), ("absent_timing", "publication_timing_unverified"),
    ("late_revision", "publication_timing_unverified"), ("source_rights", "incompatible_series"),
])
def test_blocked_releases(evidence, edit, reason):
    settings, model, params = evidence
    release = model.release
    if edit == "artifact_digest":
        release = release.model_copy(update={"artifact_sha256": "0" * 64})
    elif edit == "artifact_horizon":
        artifact = release.artifact.model_copy(update={"horizon_days": 7})
        release = release.model_copy(update={"artifact": artifact, "artifact_sha256": artifact_digest(artifact)})
    elif edit == "wrong_identity":
        model = model.model_copy(update={"series": model.series.model_copy(update={"grade": "Different"})})
    elif edit == "missing_unit":
        model = model.model_copy(update={"series": model.series.model_copy(update={"price_unit_verified": False})})
    elif edit == "wrong_snapshot":
        release = release.model_copy(update={"snapshot_sha256": "0" * 64})
    elif edit == "old_evaluation":
        model = model.model_copy(update={"evaluation": model.evaluation.model_copy(update={"test_last_target": ago(91)})})
    elif edit == "weak_baseline":
        model = model.model_copy(update={"evaluation": model.evaluation.model_copy(update={"mae": Decimal(101)})})
    elif edit == "absent_timing":
        release = release.model_copy(update={"timings": release.timings[1:]})
    elif edit == "late_revision":
        late = release.timings[0].model_copy(update={"version_published_at": NOW})
        release = release.model_copy(update={"timings": [late, *release.timings[1:]]})
    elif edit == "source_rights":
        model = model.model_copy(update={"source_eligibility": "local_research_only"})
    model = model.model_copy(update={"release": release})
    repo = MarketRepository(settings)
    try:
        service = ForecastService(ForecastRegistry("loaded", {(params["series_id"], 3): model}), repo)
        result = service.get(params["series_id"], 3)
        assert result.status == "unavailable"
        assert reason in keys(result.model_dump()) and not hasattr(result, "predicted_modal_price")
    finally:
        repo.close()


def test_old_observations_and_missing_features_never_forecast(evidence, tmp_path):
    _, model, params = evidence
    for observations, reason in [([(ago(5), 2000)], "stale_observations"),
                                 ([(ago(1), 2000), (ago(3), 2500)], "features_unavailable")]:
        new_settings = make_snapshot(tmp_path, observations)
        repo = MarketRepository(new_settings)
        try:
            release = model.release.model_copy(update={"snapshot_version": repo.metadata.dataset_version,
                                                      "snapshot_sha256": repo.verified_sha256})
            updated = model.model_copy(update={"release": release})
            service = ForecastService(ForecastRegistry("loaded", {(params["series_id"], 3): updated}), repo)
            assert keys(service.get(params["series_id"], 3).model_dump()) == {reason}
        finally:
            repo.close()


@pytest.mark.parametrize(("field", "value", "reason"), [
    ("count", 29, "insufficient_calibration"), ("independent_count", 39, "insufficient_calibration"),
    ("independent_coverage", Decimal(".70"), "unreliable_calibration"),
    ("radius", Decimal(0), "unreliable_calibration"), ("mean_width", Decimal(0), "unreliable_calibration"),
    ("first_origin", ago(51), "unreliable_calibration"), ("radius", Decimal(1300), "unreliable_calibration"),
    ("material_shift", True, "distribution_shift"), ("fit_median", Decimal(1700), "distribution_shift"),
    ("interval_approved", False, "interval_not_approved"),
])
def test_interval_can_be_withheld_independently(evidence, tmp_path, field, value, reason):
    settings, model, params = evidence
    part = "release" if field == "interval_approved" else "evaluation" if field in {"material_shift", "fit_median"} else "calibration"
    revised = model.model_copy(update={part: getattr(model, part).model_copy(update={field: value})})
    with TestClient(create_app(registry_settings(settings, tmp_path, [revised])), **LOCAL) as client:
        result = client.get(BASE + "/forecast", params=params).json()
        assert result["status"] == "available" and result["interval"]["status"] == "unavailable"
        assert keys(result["interval"]) == {reason}
        decision = client.post(BASE + "/decision", json={**COSTS, **params}).json()
        assert decision["outcome"] == "inconclusive" and decision["amounts"]["downside_net_difference_inr"] is None


@pytest.mark.parametrize(("storage", "outcome"), [(500, "wait_may_be_preferable"), (5000, "sell_now_preferable"),
                                                 (3500, "inconclusive")])
def test_decision_compares_both_scenarios(evidence, tmp_path, storage, outcome):
    settings, model, params = evidence
    with TestClient(create_app(registry_settings(settings, tmp_path, [model])), **LOCAL) as client:
        result = client.post(BASE + "/decision", json={**COSTS, **params, "storage_inr": storage,
                             "entered_current_price": {"amount": "1", "currency": "INR", "price_unit": "quintal"}}).json()
        amounts = result["amounts"]
        assert result["outcome"] == outcome and amounts["current_price_basis"] == "verified_observation"
        assert amounts["sell_now_gross_inr"] == "20000.00" and amounts["sellable_after_wait_quintals"] == "9.50"
        assert amounts["waiting_cost_inr"] == f"{storage+300:.2f}"
        assert amounts["break_even_future_price_inr_per_quintal"] == f"{(Decimal(20300 + storage) / Decimal('9.5')):.2f}"
        assert Decimal(amounts["downside_net_difference_inr"]) < Decimal(amounts["upside_net_difference_inr"])


def test_manual_calculations_never_unlock_forecasts_and_cors_stays_narrow(client):
    quote = {"amount": "2000", "currency": "INR", "price_unit": "quintal"}
    result = client.post(BASE + "/decision", json={**COSTS, "entered_current_price": quote}).json()
    assert result["outcome"] == "forecast_unavailable"
    assert result["amounts"]["break_even_future_price_inr_per_quintal"] == "2189.47"
    assert result["amounts"]["future_gross_inr"] is None
    incompatible = client.post(BASE + "/decision", json={**COSTS, "entered_current_price": {**quote, "price_unit": "unknown"}})
    assert incompatible.json()["outcome"] == "insufficient_inputs"
    assert client.post(BASE + "/decision", json={**COSTS, "loss_percent": 101}).status_code == 422
    headers = {"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST",
               "Access-Control-Request-Headers": "Content-Type"}
    response = client.options(BASE + "/decision", headers=headers)
    assert response.status_code == 200 and response.headers["Access-Control-Allow-Methods"] == "POST"
    assert "Access-Control-Allow-Credentials" not in response.headers
    assert client.options(BASE + "/forecast", headers=headers).status_code == 400
    assert client.options(BASE + "/decision", headers={**headers, "Access-Control-Request-Headers": "Authorization"}).status_code == 400
    denied = client.options(BASE + "/decision", headers={**headers, "Origin": "https://unapproved.example.test"})
    assert denied.status_code == 400 and "Access-Control-Allow-Origin" not in denied.headers


def test_restricted_research_metadata_is_loopback_only(evidence, tmp_path):
    settings, model, params = evidence
    research = model.model_copy(update={"release": None, "source_eligibility": "local_research_only"})
    configured = registry_settings(settings, tmp_path, [research])
    with TestClient(create_app(configured), **LOCAL) as client:
        status = client.get(BASE + "/forecast/status", params=params).json()
        assert status["models"] == [] and status["production_release_eligible_models"] == 0
        assert keys(client.get(BASE + "/forecast", params=params).json()) == {"model_unavailable"}
    local_settings = configured.model_copy(update={"environment": "development"})
    with TestClient(create_app(local_settings), **LOCAL) as client:
        status = client.get(BASE + "/forecast/status", params=params).json()
        assert status["models"][0]["evidence_stage"] == "evaluated_historical"
        assert "publication_timing_unverified" in {notice["key"].split(".")[-1]
                                                   for notice in status["models"][0]["release_blockers"]}
        assert client.get(BASE + "/forecast/status", params=params, headers={"Forwarded": "for=192.0.2.1"}).json()["models"] == []
        assert client.get(BASE + "/seasonality", params={"series_id": params["series_id"]},
                          headers={"Forwarded": "for=192.0.2.1"}).status_code == 403


def test_unconfigured_registry_and_explicit_offline_approval(evidence, tmp_path):
    settings, model, params = evidence
    research = model.model_copy(update={"release": None})
    source = tmp_path / "research.json"
    sha = write_document(RegistryDocument(models=[research]), source)
    assert write_document(RegistryDocument(models=[research]), source) == sha
    approval = {"model_id": model.model_id, **model.release.model_dump(exclude={"artifact", "artifact_sha256"})}
    reviewed = stage_review(source, sha, settings.market_snapshot_path, approval)
    path = tmp_path / "reviewed.json"
    reviewed_sha = write_document(reviewed, path)
    assert reviewed_sha != sha
    assert ForecastRegistry.load(settings).status == "unconfigured"
    configured = settings.model_copy(update={"market_forecast_registry_path": path,
                                             "market_forecast_registry_sha256": reviewed_sha})
    with TestClient(create_app(configured), **LOCAL) as client:
        assert client.get(BASE + "/forecast", params=params).json()["status"] == "available"


def test_seasonality_requires_observed_matched_years(tmp_path):
    end = NOW.date().replace(year=2025, month=12, day=31)
    first = end.replace(year=2024, month=1, day=1)
    dates = [first + timedelta(days=i) for i in range((end - first).days + 1)]
    settings = make_snapshot(tmp_path, [(day, 3000 if day.month in (7, 8, 9, 10) else 2000)
                                       for day in dates if day.day <= 22 or day == end])
    with TestClient(create_app(settings), **LOCAL) as client:
        series = client.get(BASE + "/series").json()["records"][0]["series"]["series_id"]
        result = client.get(BASE + "/seasonality", params={"series_id": series}).json()
        assert result["status"] == "descriptive" and result["reporting_fraction"] < 1
        assert result["relative_high_months"] == [7, 8, 9, 10]
        assert result["recurring_pattern_validated"] is False
        assert len(result["monthly"]) == 24 and len(result["comparable_years"]) == 2
        partial = client.get(BASE + "/seasonality", params={"series_id": series, "start_date": "2025-12-01",
                                                           "end_date": "2026-01-31"}).json()
        assert partial["status"] == "monthly_only" and partial["comparable_years"] == []
        assert [month["period"] for month in partial["monthly"]] == ["2025-12"]
        assert client.get(BASE + "/seasonality", params={"series_id": series, "start_date": "2025-12-01"}).status_code == 422


def test_context_reuses_public_evidence_for_only_one_exact_series(evidence, tmp_path):
    from app.modules.market.context import build_market_context
    from app.modules.market.forecast_schemas import StatusQuery
    from app.modules.market.schemas import DailyFreshness, DailyPrice, HistoryQuery, LatestPrices, Pagination
    from app.modules.market.seasonality import SeasonalityQuery, seasonal_history
    from app.modules.market.sources import DAILY_ATTRIBUTION

    settings, model, params = evidence
    repo = MarketRepository(registry_settings(settings, tmp_path, [model]))
    try:
        identity = model.series
        history = repo.history(HistoryQuery(series_id=identity.series_id, start_date=ago(8), end_date=ago(1), limit=6))
        seasons = seasonal_history(repo, SeasonalityQuery(series_id=identity.series_id))
        service = ForecastService(ForecastRegistry("loaded", {(identity.series_id, 3): model}), repo)
        registry = service.status(StatusQuery(), research_visible=False, now=NOW)
        rows = [DailyPrice(series=identity, observation_date=ago(days), modal_price="2100", min_price=None,
                           max_price=None, days_since_observed=days) for days in range(1, 8)]
        other = identity.model_copy(update={"series_id": "f" * 64})
        rows.append(rows[0].model_copy(update={"series": other, "modal_price": Decimal("2400")}))
        daily = LatestPrices(
            records=rows, source=DAILY_ATTRIBUTION, freshness=DailyFreshness(
                retrieved_at=NOW, cache="stale_fallback", age_seconds=301, ttl_seconds=300, latest_observation_date=NOW.date(),
            ), pagination=Pagination(offset=0, limit=10, returned=8, total=8, next_offset=None),
            invalid_or_out_of_scope=0,
        )
        context = build_market_context(identity, 3, daily=daily, history=history, seasonal=seasons, forecast=registry)
        assert context.series == identity and context.forecast.available
        assert len(context.current.observations) == 5 and all(row.modal_price == 2100 for row in context.current.observations)
        assert context.current.freshness.latest_observation_date == ago(1)
        assert context.current.freshness.cache == "stale_fallback"
        assert context.historical.window.observed_days == 7 and context.historical.page_observations == 6
        assert context.seasonal.observations == 7 and context.seasonal.recurring_pattern_validated is False
        other_context = build_market_context(other, 7, daily=daily, history=history, seasonal=seasons, forecast=registry)
        assert other_context.current.observations[0].modal_price == 2400
        assert other_context.historical is None and other_context.seasonal is None and not other_context.forecast.available
        serialized = context.model_dump_json()
        assert "synthetic-test-only" not in serialized and "break_even" not in serialized and "quantity" not in serialized
    finally:
        repo.close()


def test_market_context_withholds_local_history_and_unreviewed_models(evidence):
    from app.modules.market.context import build_market_context
    from app.modules.market.forecast_schemas import StatusQuery
    from app.modules.market.schemas import HistoryQuery
    from app.modules.market.seasonality import SeasonalityQuery, seasonal_history

    settings, model, params = evidence
    repo = MarketRepository(settings.model_copy(update={"environment": "development"}))
    try:
        identity = model.series
        history = repo.history(HistoryQuery(series_id=identity.series_id, start_date=ago(7), end_date=ago(1)))
        assert history.records and history.sources[0].public_display == "restricted"
        history_sources = seasonal_history(repo, SeasonalityQuery(series_id=identity.series_id))
        research = model.model_copy(update={"release": None})
        registry = ForecastService(ForecastRegistry("loaded", {(identity.series_id, 3): research}), repo)
        context = build_market_context(identity, 3, history=history, seasonal=history_sources,
                                       forecast=registry.status(StatusQuery(), research_visible=True, now=NOW))
        assert context.series is None and context.current is None and context.historical is None and context.seasonal is None
        assert not context.forecast.available
        assert {item.key for item in context.forecast.reasons} == {"market.evidence.model_unavailable"}
        assert "2600" not in context.model_dump_json() and identity.series_id not in context.model_dump_json()
    finally:
        repo.close()
