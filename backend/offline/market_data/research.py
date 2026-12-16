"""Extract a reviewed historical pilot from the published Khandelwal v134 annual CSVs."""

import argparse
import csv
import hashlib
import json
import sys
from collections.abc import Iterable
from datetime import date, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, TypeAdapter, ValidationError

from app.modules.market.observations import INDIA, DataError, Record, RowLocation, normalize_record, stable_json
from app.modules.market.provider import GODL
from app.modules.market.sources import (
    KHANDELWAL_ATTRIBUTION, KHANDELWAL_LOCAL, KHANDELWAL_PRICE, KHANDELWAL_TRAINING, KHANDELWAL_URL, Source,
)

VERSION = 134
PILOT_FIELDS = ("State", "District", "Market", "Commodity", "Variety", "Grade")
FIELDS = (*PILOT_FIELDS, "Arrival_Date", "Min_Price", "Max_Price", "Modal_Price", "Commodity_Code")
_ExtractFields = ("source_row", *FIELDS)
_MAX_EXTRACT_ROWS = 100_000
_MAX_EXTRACT_BYTES = 16 * 1024 * 1024
# Reviewed original annual files. A different release requires a new provenance check.
REVIEWED_FILES: dict[int, str] = {
    2023: "7f5a6ee607afe9731de0412862bd6e6dfe30079eacba3928432e2580136b95e1",
    2024: "59794b7a4dad2fa5e3f1a116851b584368ca99ce44a9fe90b2638e8a5faf7a60",
    2025: "0070d5c0fd8f95a2268420eaa3f9b712f74bbb179e8c09025c4f32d4999bb45a",
    2026: "881de61a36fbcd00cc992f0f98abf67e980a0011daea255383a596305f875da5",
}
# The publisher describes price units for 2001–2025. The separate 2026 file changes reporting labels.
UNVERIFIED_PRICE_PARTITION = 2026
PARTITION_2026_DATES = (date(2025, 12, 30), date(2026, 4, 21))
REVIEWED_EXTRACTS: dict[int, str] = {
    2023: "9c63776d34c4d8342002dee659e19467ee6334b5f10e1ec03d69351f8123a18a",
    2024: "b43356287c309aea265ed0259596e5505b33809a8ec2d34a3ebcaf1f4c076217",
    2025: "5dd1c184f003e55e6305c2ae3d6d636f8f597b822a58aae6101b73d43cc2c974",
    2026: "43ddfc922ba3df7b17ecf367cd2050e373a6e91ddb95520e9d3cd6e7ad9de63a",
}
Sha256 = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
SeriesSelection = tuple[Label, Label, Label, Label, Label, Label]


class FileReceipt(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)

    year: int
    raw_sha256: Sha256
    raw_bytes: int = Field(gt=0)
    examined_rows: int = Field(gt=0)
    selected_rows: int = Field(ge=0, le=_MAX_EXTRACT_ROWS)
    extract_sha256: Sha256


class Capture(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)

    version: Literal[134]
    retrieved_at: datetime
    series: Annotated[list[SeriesSelection], Field(min_length=1, max_length=20)]
    files: Annotated[list[FileReceipt], Field(min_length=1, max_length=5)]


def _digest(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def _extract_file(original: Path, output: Path, year: int, series: set[tuple]) -> FileReceipt:
    # Pandas is used only by this optional offline command.
    import pandas as pd

    if not original.is_file() or _digest(original) != REVIEWED_FILES.get(year):
        raise DataError("Original annual CSV does not match the reviewed public release.")
    markets = {key[2] for key in series}
    commodities = {key[3] for key in series}
    examined = selected = 0
    with output.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(_ExtractFields)
        for chunk in pd.read_csv(original, dtype=str, keep_default_na=False, chunksize=180_000):
            if tuple(chunk.columns) != FIELDS:
                raise DataError("Historical release columns changed.")
            examined += len(chunk)
            rows = chunk.loc[chunk["Market"].isin(markets) & chunk["Commodity"].isin(commodities)]
            for number, *values in rows.itertuples():
                if tuple(values[:len(PILOT_FIELDS)]) in series:
                    selected += 1
                    if selected > _MAX_EXTRACT_ROWS:
                        raise DataError("Pilot exceeds the maximum number of selected records.")
                    writer.writerow([number + 1, *values])
    return FileReceipt(year=year, raw_sha256=REVIEWED_FILES[year], raw_bytes=original.stat().st_size,
                       examined_rows=examined, selected_rows=selected, extract_sha256=_digest(output))


def extract(directory: Path, output: Path, selections, stamp: datetime, years: tuple[int, ...]) -> Capture:
    if (not years or len(years) != len(set(years)) or not set(years) <= REVIEWED_FILES.keys()
            or stamp.utcoffset() is None or stamp.astimezone(INDIA).year < max(years)):
        raise DataError("Select reviewed annual files and a compatible timezone-aware retrieval date.")
    if UNVERIFIED_PRICE_PARTITION in years and len(years) != 1:
        raise DataError("Archive the unit-unverified 2026 partition separately from reviewed historical observations.")
    # Validate the exact selectors before scanning the source files.
    series = TypeAdapter(Annotated[list[SeriesSelection], Field(min_length=1, max_length=20)]).validate_python(selections)
    if len(series) != len(set(series)):
        raise DataError("Pilot series filters must be distinct.")
    if output.exists():
        raise DataError("Provide a new output directory for the immutable research capture.")
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".market-pilot-", dir=output.parent) as temp:
        stage = Path(temp)
        files = [_extract_file(directory / f"{year}.csv", stage / f"{year}-selected.csv", year, set(series))
                 for year in sorted(years)]
        if not any(entry.selected_rows for entry in files):
            raise DataError("The exact pilot selection matched no observed records.")
        receipt = Capture(version=VERSION, retrieved_at=stamp, series=sorted(series), files=files)
        (stage / "research-capture.json").write_bytes(stable_json(receipt.model_dump(mode="json")))
        stage.rename(output)
    return receipt


def research_input(path: Path) -> tuple[Source, Iterable[Record]]:
    if (path / "research-capture.json").stat().st_size > 32_768:
        raise DataError("Research capture manifest exceeds its size limit.")
    receipt = Capture.model_validate_json((path / "research-capture.json").read_bytes())
    if (receipt.retrieved_at.utcoffset() is None or len({entry.year for entry in receipt.files}) != len(receipt.files)
            or any(REVIEWED_FILES.get(entry.year) != entry.raw_sha256
                   or REVIEWED_EXTRACTS.get(entry.year) != entry.extract_sha256 for entry in receipt.files)):
        raise DataError("Research capture lacks reviewed original or excerpt file checksums.")
    unknown_unit = any(entry.year == UNVERIFIED_PRICE_PARTITION for entry in receipt.files)
    if unknown_unit and len(receipt.files) != 1:
        raise DataError("Research capture mixes distinct price-unit evidence.")
    file_metadata = []
    for entry in receipt.files:
        extract_path = path / f"{entry.year}-selected.csv"
        if (extract_path.is_symlink() or not extract_path.is_file() or extract_path.stat().st_size > _MAX_EXTRACT_BYTES
                or _digest(extract_path) != entry.extract_sha256):
            raise DataError("Research excerpt checksum or file size is invalid.")
        file_metadata.append({**entry.model_dump(), "name": f"csv/{entry.year}.csv", "sha256": entry.raw_sha256})
    source = Source(
        "khandelwal_v134", KHANDELWAL_PRICE, KHANDELWAL_URL, GODL, KHANDELWAL_ATTRIBUTION,
        KHANDELWAL_LOCAL, "review_required", "review_required",
        "hold_unverified_price_denominator" if unknown_unit else KHANDELWAL_TRAINING, "hold",
        {"version": VERSION, "retrieved_at": receipt.retrieved_at.isoformat(), "files": file_metadata,
         "scope": receipt.series, "price_unit_basis": ("partition_2026_denominator_unverified" if unknown_unit
                                                       else "publisher_declared_inr_per_quintal")},
    )

    def records():
        selections = set(receipt.series)
        for entry in receipt.files:
            first, last = PARTITION_2026_DATES if unknown_unit else (date(entry.year, 1, 1), date(entry.year, 12, 31))
            file = path / f"{entry.year}-selected.csv"
            with file.open(encoding="utf-8", newline="") as handle:
                reader = csv.DictReader(handle, strict=True)
                if tuple(reader.fieldnames or ()) != _ExtractFields:
                    raise DataError("Research excerpt has unexpected columns.")
                previous = count = 0
                for row in reader:
                    position = int(row.pop("source_row"))
                    if (not previous < position <= entry.examined_rows or None in row or None in row.values()
                            or tuple(row[key] for key in PILOT_FIELDS) not in selections):
                        raise DataError("Research excerpt contains an invalid source position or series.")
                    previous = position
                    count += 1
                    observation = normalize_record(
                        row, RowLocation("khandelwal_v134", receipt.retrieved_at, f"{entry.year}.csv", position),
                        currency="INR", unit=None if unknown_unit else "quintal", first=first,
                        last=min(last, receipt.retrieved_at.astimezone(INDIA).date()),
                    )
                    # Commodity codes are publisher identifiers. They are namespaced by the source in normalization.
                    code = row["Commodity_Code"]
                    if not code.isascii() or not code.isdecimal() or len(code) > 9:
                        raise DataError("Research excerpt contains an invalid commodity code.")
                    yield Record(observation.file, observation.number, {**observation.labels, "Commodity_Code": code},
                                 observation.observation, observation.currency, observation.issue, code)
                if count != entry.selected_rows:
                    raise DataError("Research excerpt row count differs from its manifest.")
    return source, records()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--selection", type=Path, required=True)
    parser.add_argument("--retrieved-at", required=True, type=datetime.fromisoformat)
    parser.add_argument("--year", type=int, action="append", required=True)
    args = parser.parse_args()
    try:
        selection = json.loads(args.selection.read_bytes())
        receipt = extract(args.input, args.output, selection, args.retrieved_at, tuple(args.year))
        print(stable_json(receipt.model_dump(mode="json")).decode(), end="")
        return 0
    except DataError as error:
        print(error, file=sys.stderr)
    except (OSError, ValueError, ValidationError, csv.Error):
        print("The research capture could not be extracted or verified.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
