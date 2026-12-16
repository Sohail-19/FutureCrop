"""Synthetic fixtures for a reviewed research extract and its source boundary."""

import csv
import hashlib
import json
from datetime import datetime, timezone

import pytest

from app.core.config import Settings
from app.modules.market.observations import DataError
from app.modules.market.repository import MarketRepository
from offline.market_data import research
from offline.market_data.read_model import build_snapshot
from offline.market_forecasting.dataset import load_dataset

IDENTITY = ["Fixture State", "Fixture District", "Fixture Mandi", "Onion", "Fixture Variety", "FAQ"]
STAMP = datetime(2026, 1, 10, tzinfo=timezone.utc)


def test_research_capture_keeps_only_verified_exact_records_with_original_row_positions(tmp_path, monkeypatch):
    raw = tmp_path / "2023.csv"
    with raw.open("w", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(research.FIELDS)
        writer.writerow([*IDENTITY, "2023-01-01", "7.00", "13.00", "10.00", "28"])
        writer.writerow([*IDENTITY[:2], "Second Mandi", *IDENTITY[3:], "2023-01-01", "7.00", "13.00", "10.00", "28"])
        writer.writerow([*IDENTITY, "2023-01-04", "8", "14", "11.25", "28"])
    monkeypatch.setitem(research.REVIEWED_FILES, 2023, hashlib.sha256(raw.read_bytes()).hexdigest())
    output = tmp_path / "research"
    receipt = research.extract(tmp_path, output, [IDENTITY], STAMP, (2023,))
    file, = receipt.files
    assert file.examined_rows == 3 and file.selected_rows == 2
    with pytest.raises(DataError, match="reviewed original or excerpt"):
        research.research_input(output)

    monkeypatch.setitem(research.REVIEWED_EXTRACTS, 2023, file.extract_sha256)
    source, stream = research.research_input(output)
    records = list(stream)
    assert [record.number for record in records] == [1, 3]
    assert [record.labels["Modal_Price"] for record in records] == ["10.00", "11.25"]
    assert records[0].observation.price_unit == "quintal"
    assert records[0].provider_commodity_id == "28" and records[0].currency == "INR"
    assert records[0].observation.arrival_quantity is None
    path, _ = build_snapshot([research.research_input(output)], tmp_path / "store", built_at=STAMP)
    repository = MarketRepository(Settings(_env_file=None, market_snapshot_path=path))
    try:
        assert repository.state == "local_only"
        with repository._connection() as db:
            series_id = db.execute("SELECT lower(hex(id)) FROM series").fetchone()[0]
        dataset = load_dataset(path, series_id)
        assert dataset.report["sources"][0]["forecast_use_after_measurement_check"]
        assert dataset.report["coverage"]["observations"] == 2
        assert not dataset.report["horizons"][0]["forecasting_evaluation_eligible"]
    finally:
        repository.close()
    settings = Settings(_env_file=None, environment="production", cors_origins=("https://example.test",),
                        market_snapshot_path=path, market_snapshot_sha256=hashlib.sha256(path.read_bytes()).hexdigest())
    repository = MarketRepository(settings)
    try:
        assert repository.state == "production_blocked"
    finally:
        repository.close()
    excerpt = output / "2023-selected.csv"
    excerpt.write_text(excerpt.read_text().replace("11.25", "12.25"))
    with pytest.raises(DataError, match="checksum"):
        research.research_input(output)
    manifest_file = output / "research-capture.json"
    manifest = json.loads(manifest_file.read_bytes())
    manifest["files"][0]["extract_sha256"] = hashlib.sha256(excerpt.read_bytes()).hexdigest()
    manifest_file.write_text(json.dumps(manifest))
    with pytest.raises(DataError, match="reviewed original or excerpt"):
        research.research_input(output)


def test_2026_partition_keeps_actual_boundary_dates_and_never_inherits_old_units(tmp_path, monkeypatch):
    raw = tmp_path / "2026.csv"
    with raw.open("w", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(research.FIELDS)
        writer.writerow([*IDENTITY, "2025-12-30", "7.00", "13.00", "10.00", "28"])
        writer.writerow([*IDENTITY, "2026-01-04", "8.00", "14.00", "11.00", "28"])
    monkeypatch.setitem(research.REVIEWED_FILES, 2026, hashlib.sha256(raw.read_bytes()).hexdigest())
    output = tmp_path / "research-2026"
    with pytest.raises(DataError, match="separately"):
        research.extract(tmp_path, output, [IDENTITY], STAMP, (2025, 2026))
    receipt = research.extract(tmp_path, output, [IDENTITY], STAMP, (2026,))
    monkeypatch.setitem(research.REVIEWED_EXTRACTS, 2026, receipt.files[0].extract_sha256)
    source, stream = research.research_input(output)
    records = list(stream)
    assert [record.observation.observation_date.isoformat() for record in records] == ["2025-12-30", "2026-01-04"]
    assert all(record.currency == "INR" and record.observation.price_unit is None for record in records)
    assert source.manifest["price_unit_basis"] == "partition_2026_denominator_unverified"
    path, _ = build_snapshot([research.research_input(output)], tmp_path / "store", built_at=STAMP)
    repository = MarketRepository(Settings(_env_file=None, market_snapshot_path=path))
    try:
        with repository._connection() as db:
            series_id = db.execute("SELECT lower(hex(id)) FROM series").fetchone()[0]
        report = load_dataset(path, series_id).report
        assert not report["eligibility"]["historical_visualization"]
        assert all(not horizon["forecasting_evaluation_eligible"] for horizon in report["horizons"])
    finally:
        repository.close()
