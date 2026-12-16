"""Validate pinned crop evidence locally and emit a deterministic context-only report."""

import argparse
from collections import Counter
import csv
from dataclasses import asdict, dataclass
from hashlib import sha256
from io import BytesIO, StringIO
import json
from math import isfinite
from pathlib import Path
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

EVIDENCE_DIR = Path(__file__).resolve().parent / "crop_data" / "evidence"


@dataclass(frozen=True)
class Source:
    identifier: str
    publisher: str
    version: str
    url: str
    filename: str
    size: int
    sha256: str
    purpose: str
    license: str = "CC-BY-4.0"


WHEAT = Source(
    "10.5281/zenodo.24073474", "Reager et al. / Zenodo", "v1.0, 2026-11-09",
    "https://zenodo.org/api/records/24073474/files/wheat_equivalent_yield_dataset.zip/content",
    "wheat_equivalent_yield_dataset.zip", 13658, "89f8fc355298bb42c9a38ad1d53ac956b135fb1d47ea54aeeabac18362b3cf0e",
    "single_site_wheat_trial_outcomes",
)
RICE = Source(
    "10.5281/zenodo.4561988", "Wapongnungsang et al. / Zenodo", "deposit issued 2021-01-26",
    "https://zenodo.org/api/records/4561988/files/data%20sets.docx/content",
    "mizoram-rice-tables.docx", 37866, "40b2f2906bb5873a0e9d575882329487553166de0a811fa3c5734f2db8c4945e",
    "two_fallows_single_locality_rice_treatment_outcomes",
)
GAEZ = Source(
    "FAO CKAN a55c337e-f7e6-4d2f-aa8e-6d2199171c37", "FAO and IIASA / FAO catalog", "GAEZ v5 crop summary sample",
    "https://data.fao.org/catalog/dataset/a55c337e-f7e6-4d2f-aa8e-6d2199171c37/resource/"
    "30c09503-8f35-447c-a1c6-d6c53d601335/download/gaez-sample.csv",
    "gaez-sample.csv", 49401, "ee89704689d1c45353e72d2f92ee6e67122163a6b62995ea0fe5bbfdbce91feb",
    "country_level_modeled_suitability_sample",
)
WHEAT_COLUMNS = (
    "Year", "Replicated treatment", "Plant Density", "System grain yield", "Plant height", "Tillers",
    "Effective Tillers", "Ear length", "grains/spike", "Test Wt.", "Grain yield", "Straw yield", "Biological yield",
    "Harvest index", "B:C", "DM-30 DAS", "DM-60 DAS", "DM-90 DAS", "DMH", "Transpiration", "Stomatal comductance",
)
WHEAT_DICTIONARY_SHA256 = "406b2d8238be95795adb0081b14cf0b641dd1987489211c6d3c10c71e9f3e023"
RICE_GRAIN_HEADER = "Weight of rice components in the clumps g m-2"
RICE_TREATMENTS = ("Control", "Microbial", "Rock phosphate", "Microbial+ rock phosphate")
WORD_XML = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}


def pinned_bytes(directory: Path, source: Source) -> bytes:
    with (directory / source.filename).open("rb") as stream:
        raw = stream.read(source.size + 1)
    if len(raw) != source.size or sha256(raw).hexdigest() != source.sha256:
        raise ValueError(f"Digest or size mismatch: {source.filename}")
    return raw


def measurement(value: str, reading: str) -> float:
    if not value.strip():
        raise ValueError(f"Missing measurement: {reading}")
    try:
        number = float(value)
    except ValueError:
        raise ValueError(f"Non-numeric measurement: {reading}") from None
    if not isfinite(number) or number < 0:
        raise ValueError(f"Invalid measurement: {reading}")
    return number


def wheat_observations(raw: bytes) -> list[dict]:
    with ZipFile(BytesIO(raw)) as archive:
        # The full input digest pins the dictionary; verify the projection's original outcome definition as well.
        if sha256(archive.read("DATA_DICTIONARY.md")).hexdigest() != WHEAT_DICTIONARY_SHA256:
            raise ValueError("Wheat measurement dictionary differs from the reviewed version.")
        table = archive.read("data.csv").decode("utf-8-sig")
    reader = csv.reader(StringIO(table, newline=""), strict=True)
    if tuple(next(reader, [])) != WHEAT_COLUMNS:
        raise ValueError("Unexpected wheat CSV header.")
    expected = {(str(year), f"R{rep}T{system}W{variety}") for year in (2021, 2022)
                for rep in range(1, 4) for system in range(1, 8) for variety in range(1, 6)}
    rows = {}
    for row in reader:
        if len(row) != len(WHEAT_COLUMNS):
            raise ValueError(f"Unexpected wheat row width at line {reader.line_num}.")
        year, treatment = key = tuple(row[:2])
        if key not in expected:
            raise ValueError(f"Unexpected wheat collection ID at line {reader.line_num}.")
        if key in rows:
            raise ValueError(f"Duplicate wheat collection ID at line {reader.line_num}.")
        values = {name: measurement(value, name) for name, value in zip(WHEAT_COLUMNS[2:], row[2:], strict=True)}
        if values["Harvest index"] > 100:
            raise ValueError("Invalid measurement: Harvest index")
        rows[key] = {"collection_id": f"{year}/{treatment}", "crop_year_start": int(year),
                     "treatment": treatment, "grain_yield_q_ha_at_10_percent_moisture": values["Grain yield"]}
    if rows.keys() != expected:
        raise ValueError("Incomplete wheat trial year and treatment coverage.")
    return [rows[key] for key in sorted(rows)]


def rice_observations(raw: bytes) -> list[dict]:
    with ZipFile(BytesIO(raw)) as archive:
        document = ElementTree.fromstring(archive.read("word/document.xml"))
    body = document.find("w:body", WORD_XML)
    if body is None:
        raise ValueError("Missing rice document body.")
    tables = {}
    title = ""
    for node in body:
        if node.tag == f"{{{WORD_XML['w']}}}p":
            title = "".join(node.itertext()).strip()
        elif title.startswith("Rice productivity data ") and node.tag == f"{{{WORD_XML['w']}}}tbl":
            if title in tables:
                raise ValueError("Duplicate rice productivity table.")
            tables[title] = [["".join(cell.itertext()).strip() for cell in row.findall("w:tc", WORD_XML)]
                             for row in node.findall("w:tr", WORD_XML)]
    rows = []
    for fallow in ("FL-10", "FL-15"):
        table = tables.get(f"Rice productivity data {fallow}", [])
        if (len(table) < 2 or len(table[0]) < 5 or table[0][4] != RICE_GRAIN_HEADER
                or table[1][6:9] != ["R1", "R2", "R3"]):
            raise ValueError(f"Missing or incompatible rice grain table: {fallow}")
        treatments = {}
        for cells in table[2:]:
            if len(cells) < 2 or cells[1] != "Rice grains":
                continue
            if (len(cells) != 14 or cells[0] not in RICE_TREATMENTS or cells[0] in treatments
                    or cells[9] != "" or cells[10] != "Grains"):
                raise ValueError(f"Invalid or duplicate rice treatment record: {fallow}")
            # These grain columns repeat the measured outcome elsewhere in the same table. Use one copy.
            treatments[cells[0]] = [measurement(value, "rice grain mass per square metre") for value in cells[6:9]]
        if set(treatments) != set(RICE_TREATMENTS):
            raise ValueError(f"Incomplete rice treatment coverage: {fallow}")
        for treatment in RICE_TREATMENTS:
            for replicate, grain in enumerate(treatments[treatment], start=1):
                rows.append({"collection_id": f"{fallow}/{treatment}/R{replicate}", "fallow": fallow,
                             "treatment": treatment, "replicate": replicate, "grain_mass_g_m2": grain})
    return rows


def gaez_sample(raw: bytes) -> dict:
    reader = csv.DictReader(StringIO(raw.decode("utf-8-sig"), newline=""), strict=True)
    fields = {"iso3", "Crop", "country", "time_period", "geographic_level", "Y_MS"}
    if not fields.issubset(reader.fieldnames or ()):
        raise ValueError("Unexpected FAO GAEZ sample schema.")
    rows = list(reader)
    if not rows or any(None in row or any(row[field] is None for field in fields) for row in rows):
        raise ValueError("Incomplete FAO GAEZ sample rows.")
    invalid_yield = 0
    for row in rows:
        try:
            measurement(row["Y_MS"], "Y_MS")
        except ValueError:
            invalid_yield += 1
    return {"rows": len(rows), "distinct_country_codes": len({row["iso3"] for row in rows}),
            "crop_counts": dict(Counter(row["Crop"] for row in rows)),
            "india_records": [{field: row[field] for field in ("Crop", "time_period", "geographic_level")}
                              for row in rows if row["iso3"] == "IND"],
            "invalid_y_ms": invalid_yield}


def evidence_report(directory: Path) -> dict:
    wheat = wheat_observations(pinned_bytes(directory, WHEAT))
    rice = rice_observations(pinned_bytes(directory, RICE))
    return {
        "schema_version": 1,
        "training_ready": False,
        "rejection_reasons": ["no_field_level_recommendation_target", "no_compatible_seven_feature_measurements",
                              "no_independent_within_crop_geographic_holdout"],
        "sources": [
            {**asdict(WHEAT), "crop": "wheat", "location_group": "KVK Lunkaransar, Bikaner, Rajasthan, India",
             "collection_counts": dict(Counter(row["crop_year_start"] for row in wheat)), "observations": wheat},
            {**asdict(RICE), "crop": "rice", "location_group": "Lengpui, Mizoram, India",
             "collection_counts": dict(Counter(row["fallow"] for row in rice)), "observations": rice},
            {**asdict(GAEZ), "audit": gaez_sample(pinned_bytes(directory, GAEZ))},
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, default=EVIDENCE_DIR)
    args = parser.parse_args()
    try:
        print(json.dumps(evidence_report(args.directory), sort_keys=True, indent=2, allow_nan=False))
    except (OSError, ValueError, BadZipFile, KeyError, csv.Error, ElementTree.ParseError) as error:
        parser.exit(1, f"Crop evidence rejected: {error}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
