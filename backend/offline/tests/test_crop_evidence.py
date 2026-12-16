"""Synthetic tests for the pinned context-evidence intake."""

import csv
from dataclasses import replace
from hashlib import sha256
from io import BytesIO, StringIO
import itertools
import json
from xml.etree import ElementTree
from zipfile import ZipFile

import pytest

from offline import crop_evidence as evidence


def csv_bytes(rows):
    stream = StringIO(newline="")
    csv.writer(stream, lineterminator="\n").writerows(rows)
    return stream.getvalue().encode()


def archive(**files):
    raw = BytesIO()
    with ZipFile(raw, "w") as zipped:
        for name, content in files.items():
            zipped.writestr(name, content)
    return raw.getvalue()


@pytest.fixture
def wheat(monkeypatch):
    dictionary = b"synthetic measurement dictionary"
    monkeypatch.setattr(evidence, "WHEAT_DICTIONARY_SHA256", sha256(dictionary).hexdigest())
    rows = [[year, f"R{rep}T{system}W{variety}", *([2.0] * 19)] for year, rep, system, variety in
            itertools.product((2021, 2022), range(1, 4), range(1, 8), range(1, 6))]

    def pack(rows, *, header=evidence.WHEAT_COLUMNS, units=dictionary):
        return archive(**{"data.csv": csv_bytes([header, *rows]), "DATA_DICTIONARY.md": units})

    return rows, pack


def rice_document(*, unit=evidence.RICE_GRAIN_HEADER, duplicate=False):
    ns = evidence.WORD_XML["w"]
    root = ElementTree.Element(f"{{{ns}}}document")
    body = ElementTree.SubElement(root, f"{{{ns}}}body")
    for fallow in ("FL-10", "FL-15"):
        ElementTree.SubElement(body, f"{{{ns}}}p").text = f"Rice productivity data {fallow}"
        table = ElementTree.SubElement(body, f"{{{ns}}}tbl")
        rows = [["", "", "", "", unit], ["", "", "", "", "", "", "R1", "R2", "R3"]]
        rows.extend([name, "Rice grains", "", "", "", "", "43", "44", "45", "", "Grains", "43", "44", "45"]
                    for name in evidence.RICE_TREATMENTS)
        if duplicate:
            rows.append(rows[-1])
        for row in rows:
            node = ElementTree.SubElement(table, f"{{{ns}}}tr")
            for text in row:
                ElementTree.SubElement(node, f"{{{ns}}}tc").text = text
    return archive(**{"word/document.xml": ElementTree.tostring(root)})


def stage_local_source(monkeypatch, directory, name, raw):
    source = getattr(evidence, name)
    monkeypatch.setattr(evidence, name, replace(source, size=len(raw), sha256=sha256(raw).hexdigest()))
    (directory / source.filename).write_bytes(raw)


def test_pinned_manifest_requires_the_exact_received_bytes(tmp_path):
    source = replace(evidence.WHEAT, size=4, sha256=sha256(b"test").hexdigest())
    (tmp_path / source.filename).write_bytes(b"test")
    assert evidence.pinned_bytes(tmp_path, source) == b"test"
    (tmp_path / source.filename).write_bytes(b"Test")
    with pytest.raises(ValueError, match="Digest or size mismatch"):
        evidence.pinned_bytes(tmp_path, source)


@pytest.mark.parametrize(("value", "error"), [("", "Missing"), ("n/a", "Non-numeric"), ("nan", "Invalid"), (-1, "Invalid")])
def test_wheat_rejects_missing_or_invalid_numeric_measurements(wheat, value, error):
    rows, pack = wheat
    rows[0][10] = value
    with pytest.raises(ValueError, match=error + " measurement: Grain yield"):
        evidence.wheat_observations(pack(rows))


def test_wheat_validates_dictionary_header_and_coverage(wheat):
    rows, pack = wheat
    with pytest.raises(ValueError, match="dictionary"):
        evidence.wheat_observations(pack(rows, units=b"unreviewed units"))
    with pytest.raises(ValueError, match="header"):
        evidence.wheat_observations(pack(rows, header=evidence.WHEAT_COLUMNS[:-1]))
    with pytest.raises(ValueError, match="Duplicate wheat collection ID"):
        evidence.wheat_observations(pack([*rows, rows[0]]))
    with pytest.raises(ValueError, match="Incomplete wheat trial"):
        evidence.wheat_observations(pack(rows[:-1]))
    assert evidence.wheat_observations(pack(rows)) == evidence.wheat_observations(pack(reversed(rows)))


def test_rice_keeps_native_outcome_units_and_preserves_collection_identity():
    observations = evidence.rice_observations(rice_document())
    assert len({row["collection_id"] for row in observations}) == len(observations) == 24
    assert observations[0]["grain_mass_g_m2"] == 43
    with pytest.raises(ValueError, match="incompatible rice grain table"):
        evidence.rice_observations(rice_document(unit="Weight of rice components in the clumps kg m-2"))
    with pytest.raises(ValueError, match="duplicate rice treatment"):
        evidence.rice_observations(rice_document(duplicate=True))


def test_evidence_keeps_incompatible_sources_separate_and_blocks_training(tmp_path, monkeypatch, wheat):
    rows, pack = wheat
    stage_local_source(monkeypatch, tmp_path, "WHEAT", pack(rows))
    stage_local_source(monkeypatch, tmp_path, "RICE", rice_document())
    stage_local_source(monkeypatch, tmp_path, "GAEZ", csv_bytes([
        ("iso3", "Crop", "country", "time_period", "geographic_level", "Y_MS"),
        ("IND", "Wheat", "India", "1981-2000", "Country", "whe"),
    ]))
    report = evidence.evidence_report(tmp_path)
    assert report["training_ready"] is False
    assert "no_independent_within_crop_geographic_holdout" in report["rejection_reasons"]
    wheat_report, rice_report, gaez_report = report["sources"]
    assert len(wheat_report["observations"]) == 210 and wheat_report["license"] == "CC-BY-4.0"
    assert len(rice_report["observations"]) == 24 and rice_report["collection_counts"] == {"FL-10": 12, "FL-15": 12}
    assert gaez_report["audit"]["invalid_y_ms"] == 1 and "observations" not in gaez_report
    assert all("split" not in row for source in report["sources"] for row in source.get("observations", []))
    assert json.dumps(report, sort_keys=True) == json.dumps(evidence.evidence_report(tmp_path), sort_keys=True)
