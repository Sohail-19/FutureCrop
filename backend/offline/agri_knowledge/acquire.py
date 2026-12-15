"""Store bounded, immutable research copies with local integrity receipts."""

import hashlib
import re
from collections.abc import Iterable
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic

import httpx

from app.modules.assistant.knowledge_records.schema import Receipt, Source

MAX_BYTES = 16 * 1024 * 1024
CHUNK_BYTES = 64 * 1024
REQUEST_SECONDS = 8
DOWNLOAD_SECONDS = 35
MEDIA_TYPES = {"pdf": {"application/pdf"}, "html": {"text/html", "application/xhtml+xml"}}


class AcquisitionError(ValueError):
    """Expected acquisition failure with operator-safe detail."""


def _check_format(prefix: bytes, artifact_format: str) -> None:
    sample = prefix.lstrip(b"\xef\xbb\xbf \r\t\n").lower()
    if artifact_format == "pdf" and sample.startswith(b"%pdf-"):
        return
    if artifact_format == "html" and re.search(rb"<(?:!doctype\s+html|html[\s>])", sample):
        return
    raise AcquisitionError("Document signature does not match the registered format.")


def _copy_document(
    chunks: Iterable[bytes], output: Path | None, source: Source, byte_limit: int,
    declared_bytes: int | None = None, deadline: float | None = None,
) -> tuple[str, int]:
    digest = hashlib.sha256()
    byte_count = 0
    prefix = bytearray()
    tail = b""
    stream = output.open("xb") if output is not None else None
    try:
        for chunk in chunks:
            if deadline is not None and monotonic() > deadline:
                raise AcquisitionError("Publisher download exceeded the time limit.")
            byte_count += len(chunk)
            if byte_count > byte_limit:
                raise AcquisitionError("Document exceeds the byte limit.")
            prefix.extend(chunk[:max(0, 1024 - len(prefix))])
            if source.artifact_format == "pdf":
                tail = (tail + chunk)[-1024:]
            digest.update(chunk)
            if stream is not None:
                stream.write(chunk)
    finally:
        if stream is not None:
            stream.close()
    if not byte_count or (declared_bytes is not None and byte_count != declared_bytes):
        raise AcquisitionError("Document is empty or incomplete.")
    _check_format(prefix, source.artifact_format)
    if source.artifact_format == "pdf" and b"%%EOF" not in tail:
        raise AcquisitionError("PDF document is incomplete.")
    checksum = digest.hexdigest()
    if source.expected_sha256 and checksum != source.expected_sha256:
        raise AcquisitionError("Document does not match the reviewed checksum. Review the publisher revision.")
    return checksum, byte_count


def read_artifact(source: Source, root: Path) -> Receipt | None:
    folder = root / source.id
    if not folder.exists():
        return None
    if not source.rights.local_research or not source.artifact_format:
        raise AcquisitionError("An artifact exists for a source without local acquisition permission.")
    try:
        receipt = Receipt.model_validate_json((folder / "receipt.json").read_bytes())
        if (receipt.source_id, receipt.original_url, receipt.filename) != (
            source.id, source.original_url, "source." + source.artifact_format,
        ):
            raise AcquisitionError("The local receipt does not match the registered source.")
        with (folder / receipt.filename).open("rb") as stream:
            observed = _copy_document(iter(lambda: stream.read(CHUNK_BYTES), b""), None, source, MAX_BYTES)
        if observed != (receipt.sha256, receipt.byte_count):
            raise AcquisitionError("The local artifact failed its integrity check.")
        return receipt
    except AcquisitionError:
        raise
    except (OSError, ValueError):
        raise AcquisitionError("The local artifact or receipt could not be read.") from None


def acquire(
    source: Source, root: Path, *, import_path: Path | None = None, byte_limit: int = MAX_BYTES,
    transport: httpx.BaseTransport | None = None,
) -> tuple[Receipt, bool]:
    """Return the integrity receipt and whether a new copy was written."""
    if not source.rights.local_research or not source.original_url or not source.artifact_format:
        raise AcquisitionError("Local acquisition is withheld for this source.")
    if import_path is not None and not source.expected_sha256:
        raise AcquisitionError("Local import requires a reviewed SHA-256 pin.")
    if not 0 < byte_limit <= MAX_BYTES:
        raise AcquisitionError("Invalid byte limit.")
    existing = read_artifact(source, root)
    if existing is not None:
        return existing, False
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        # Only a complete directory with verified data and its receipt becomes visible.
        with TemporaryDirectory(prefix=".partial-", dir=root) as staging:
            directory = Path(staging)
            name = "source." + source.artifact_format
            if import_path is None:
                checksum, byte_count = _download(source, directory / name, byte_limit, transport)
            else:
                if not import_path.is_file() or import_path.stat().st_size > byte_limit:
                    raise AcquisitionError("Import must be a regular document within the byte limit.")
                with import_path.open("rb") as stream:
                    checksum, byte_count = _copy_document(iter(lambda: stream.read(CHUNK_BYTES), b""),
                                                          directory / name, source, byte_limit)
            receipt = Receipt(
                source_id=source.id, original_url=source.original_url, retrieved_at=datetime.now(timezone.utc),
                method="download" if import_path is None else "verified_import",
                sha256=checksum, byte_count=byte_count, filename=name,
            )
            (directory / "receipt.json").write_text(receipt.model_dump_json(indent=2) + "\n", encoding="utf-8")
            try:
                directory.rename(root / source.id)
            except OSError:
                concurrent = read_artifact(source, root)
                if concurrent is None or concurrent.sha256 != checksum:
                    raise
                return concurrent, False
            return receipt, True
    except AcquisitionError:
        raise
    except OSError:
        raise AcquisitionError("Local acquisition could not be saved.") from None


def _download(
    source: Source, destination: Path, byte_limit: int, transport: httpx.BaseTransport | None,
) -> tuple[str, int]:
    deadline = monotonic() + DOWNLOAD_SECONDS
    try:
        with httpx.Client(timeout=REQUEST_SECONDS, follow_redirects=False, trust_env=False, transport=transport) as client:
            with client.stream("GET", source.original_url, headers={
                "Accept": ", ".join(sorted(MEDIA_TYPES[source.artifact_format])),
                "Accept-Encoding": "identity",
                "User-Agent": "FutureCrop offline source review",
            }) as response:
                if response.status_code != 200:
                    raise AcquisitionError(f"Publisher returned HTTP {response.status_code}.")
                media_type = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
                if media_type not in MEDIA_TYPES[source.artifact_format]:
                    raise AcquisitionError("Publisher returned an unexpected content type.")
                if response.headers.get("content-encoding", "identity").lower() != "identity":
                    raise AcquisitionError("Publisher returned an unexpected content encoding.")
                length = response.headers.get("content-length")
                if length is not None and (not length.isascii() or not length.isdecimal() or len(length) > 12):
                    raise AcquisitionError("Publisher returned an invalid content length.")
                declared_bytes = int(length) if length is not None else None
                if declared_bytes is not None and declared_bytes > byte_limit:
                    raise AcquisitionError("Document exceeds the byte limit.")
                return _copy_document(response.iter_bytes(chunk_size=CHUNK_BYTES), destination, source, byte_limit,
                                      declared_bytes, deadline)
    except httpx.HTTPError:
        raise AcquisitionError("Publisher connection failed or returned an incomplete document.") from None
