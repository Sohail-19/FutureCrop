"""Synthetic fixtures for validating the offline pipeline."""

import csv
import io
import json

import pandas as pd
import pytest

from offline import crop_dataset as crop


def csv_bytes(*rows, header=crop.COLUMNS, newline="\n"):
    output = io.StringIO(newline="")
    writer = csv.writer(output, lineterminator=newline)
    writer.writerow(header)
    writer.writerows(rows)
    return output.getvalue().encode("utf-8")


def row(n=40, label="rice", temperature=25):
    return (n, 21, 60, temperature, 71, 6.5, 120.5, label)


@pytest.mark.parametrize("raw", [
    csv_bytes(row(), header=crop.COLUMNS[:-1] + ("N",)),
    csv_bytes(row()[:-1]),
    csv_bytes(row() + ("extra",)),
    csv_bytes(),
    b"\xff",
    csv_bytes() + b'"unclosed',
])
def test_rejects_bad_schema_encoding_or_row_width(raw):
    with pytest.raises(ValueError):
        crop.audit(raw)


def test_reports_missing_invalid_and_nonfinite_fields_separately():
    frame = csv_bytes(
        (" ", "bad", -1, "-inf", 101, -0.1, -1, "wheat"),
        (0, 0, 0, 0, 0, 0, "NaN", "N/A"),
    )
    _, report = crop.audit(frame)
    assert report["missing"] == dict.fromkeys(crop.COLUMNS, 0) | {"N": 1, "rainfall": 1, "label": 1}
    assert report["invalid"] == dict.fromkeys(crop.COLUMNS, 1) | {"N": 0}
    with pytest.raises(ValueError, match="missing or invalid"):
        crop.prepare(pd.DataFrame(), report)


def test_normalizes_labels_numbers_and_line_endings_without_converting_units():
    first = row(label=" BLACK-GRAM ")
    second = ("40.0", *first[1:-1], "black gram")
    frame, report = crop.audit(csv_bytes(first, second))
    _, windows = crop.audit(csv_bytes(first, second, newline="\r\n"))
    assert report["sha256_lf"] == windows["sha256_lf"]
    assert report["sha256_bytes"] != windows["sha256_bytes"]
    assert report["class_counts"] == {"blackgram": 2}
    assert report["exact_duplicate_rows"] == 1
    assert frame.loc[0, list(crop.FEATURES)].tolist() == list(first[:-1])
    assert report["pearson"]["N"]["P"] is None


@pytest.mark.parametrize("temperature, conflicts", [(25, 2), (25.05, 0)])
def test_identical_or_near_identical_measurements_with_different_labels_require_review(temperature, conflicts):
    frame, report = crop.audit(csv_bytes(row(), row(label="cotton", temperature=temperature)))
    assert report["conflicting_feature_rows"] == conflicts
    assert report["mixed_label_groups"] == 1
    with pytest.raises(ValueError, match="conflicting crop labels"):
        crop.split_rows(frame)


def test_groups_are_transitive_and_stratified_splits_are_reproducible():
    rows = [row(n, label) for label, start in [("rice", 1), ("cotton", 101)] for n in range(start, start + 20)]
    rows += [row(1, temperature=25.09), row(1, temperature=25.18)]
    frame, report = crop.audit(csv_bytes(*rows))
    reordered, _ = crop.audit(csv_bytes(*reversed(rows)))
    result = crop.split_rows(frame)
    pd.testing.assert_frame_equal(result, crop.split_rows(reordered))
    group = result.loc[result["N"].eq(1)]
    assert report["near_duplicate_groups"] == 1
    assert report["near_duplicate_rows"] == 3
    assert len(group) == 3 and group["group_id"].nunique() == group["split"].nunique() == 1
    assert result.groupby("group_id")["split"].nunique().eq(1).all()
    for _, members in result.groupby("label"):
        counts = members.groupby("split")["group_id"].nunique().to_dict()
        assert counts == {"train": 14, "validation": 3, "test": 3}


def test_small_class_cannot_produce_three_independent_splits():
    frame, _ = crop.audit(csv_bytes(row(1), row(2)))
    with pytest.raises(ValueError, match="at least three"):
        crop.split_rows(frame)


def test_preparation_checks_version_and_export_is_reproducible(tmp_path, monkeypatch):
    raw = csv_bytes(row(48), row(49), row(50))
    source, report = crop.audit(raw)
    with pytest.raises(ValueError, match="checksum"):
        crop.prepare(source, report)

    monkeypatch.setattr(crop, "BENCHMARK_SHA256", report["sha256_lf"])
    monkeypatch.setattr(crop, "LOCAL_FILES", tmp_path / "crop_data")
    frame, report = crop.audit(raw)
    artifact = crop.prepare(frame, report)
    assert artifact["release_approved"] is False
    assert artifact["split_counts"] == {"test": 1, "train": 1, "validation": 1}
    destination = crop.write_prepared(artifact)
    initial = destination.read_bytes()
    assert json.loads(initial) == artifact
    assert crop.write_prepared(crop.prepare(frame, report)).read_bytes() == initial
    with pytest.raises(ValueError):
        crop.write_prepared({"invalid_value": float("nan")})
    assert list(destination.parent.iterdir()) == [destination]
    assert destination.read_bytes() == initial
