"""Build and verify the versioned SQLite database of approved public summaries."""

import hashlib
import json
import os
import platform
import sqlite3
import unicodedata
from collections import Counter
from contextlib import closing
from pathlib import Path
from tempfile import NamedTemporaryFile

from pydantic import AwareDatetime, Field, ValidationError, __version__ as pydantic_version

from .processing import CHUNK_SCHEMA, MAX_WORDS, PublicChunk, public_chunks, sha256_text
from .schema import Contract, Digest, Manifest
from .terminology import COUNTRIES, CROPS, MAX_TERMS, STATES, STOP_WORDS, TOPICS, document_terms, words

INDEX_SCHEMA = 1
APPLICATION_ID = 0x4643414B
MAX_INDEX_BYTES = 8 * 1024 * 1024
COLUMN_WEIGHTS = (3.0, 1.5, 2.0)
RANK_VERSION = 1
MAX_CANDIDATES = 160
MIN_EVIDENCE_SCORE = 2.5
RELATIVE_EVIDENCE_SCORE = 0.48
TOKENIZER = "unicode61 categories 'L* N* Mn Mc Me' tokenchars '_'"
INDEX_DDL = """
CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE chunks (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL,
    language TEXT NOT NULL CHECK(language IN ('en', 'hi')),
    eligibility TEXT NOT NULL CHECK(eligibility = 'public'),
    payload TEXT NOT NULL
) STRICT;
CREATE INDEX chunks_source ON chunks(source_id, language);
CREATE VIRTUAL TABLE terms USING fts5(title, content, tags,
    tokenize = "unicode61 categories 'L* N* Mn Mc Me' tokenchars '_'");
"""


class KnowledgeIndexError(ValueError):
    """A public knowledge index is missing, malformed, or untrusted."""


class IndexRelease(Contract):
    schema_version: int
    chunk_schema_version: int
    manifest_sha256: Digest
    content_sha256: Digest
    index_sha256: Digest
    source_count: int = Field(gt=0)
    chunk_count: int = Field(gt=0)
    languages: dict[str, int]
    processing: dict
    retrieval: dict
    versions: dict[str, str]


class BuildReceipt(IndexRelease):
    built_at: AwareDatetime


def file_sha256(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def retrieval_configuration() -> dict:
    vocabulary = json.dumps([CROPS, TOPICS, STATES, COUNTRIES, sorted(STOP_WORDS)], ensure_ascii=False, sort_keys=True)
    return {"version": RANK_VERSION, "tokenizer": TOKENIZER, "bm25_columns": list(COLUMN_WEIGHTS),
            "vocabulary_sha256": sha256_text(vocabulary), "max_query_terms": MAX_TERMS, "max_candidates": MAX_CANDIDATES,
            "minimum_evidence_score": MIN_EVIDENCE_SCORE, "relative_evidence_score": RELATIVE_EVIDENCE_SCORE}


def index_metadata(manifest: Manifest, chunks: tuple[PublicChunk, ...]) -> dict:
    return {
        "schema_version": INDEX_SCHEMA,
        "chunk_schema_version": CHUNK_SCHEMA,
        "manifest_sha256": hashlib.sha256(manifest.canonical_bytes()).hexdigest(),
        "content_sha256": sha256_text("\n".join(chunk.model_dump_json() for chunk in chunks)),
        "source_count": len({chunk.citation.source_id for chunk in chunks}),
        "chunk_count": len(chunks),
        "languages": dict(sorted(Counter(chunk.language for chunk in chunks).items())),
        "processing": {"normalization": "NFC", "section_word_limit": MAX_WORDS, "projection": "reviewed_original_summaries"},
        "retrieval": retrieval_configuration(),
        "versions": {"python": platform.python_version(), "sqlite": sqlite3.sqlite_version,
                     "unicode": unicodedata.unidata_version, "pydantic": pydantic_version},
    }


def _add_chunk(db: sqlite3.Connection, chunk: PublicChunk) -> None:
    cursor = db.execute("INSERT INTO chunks (id,source_id,language,eligibility,payload) VALUES (?,?,?,?,?)",
                        (chunk.id, chunk.citation.source_id, chunk.language, chunk.eligibility, chunk.model_dump_json()))
    # Limitations are carried as evidence, but warnings and exclusions must not become retrieval triggers.
    content, topics = document_terms(chunk.citation.title, chunk.content,
                                     " ".join(chunk.growth_stages), " ".join(chunk.seasons))
    tags = " ".join((*[f"topic_{topic}" for topic in topics], *[f"crop_{crop}" for crop in chunk.crops]))
    db.execute("INSERT INTO terms (rowid,title,content,tags) VALUES (?,?,?,?)",
               (cursor.lastrowid, " ".join(words(chunk.citation.title)), " ".join(content), tags))


def build_public_index(manifest: Manifest, destination: Path) -> IndexRelease:
    """Atomic offline build with a fixed write order. Research files are not build inputs."""
    chunks = public_chunks(manifest)
    if not chunks:
        raise KnowledgeIndexError("No sources are eligible for public retrieval.")
    metadata = index_metadata(manifest, chunks)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=destination.parent, prefix=".knowledge-", delete=False) as staging:
        temporary = Path(staging.name)
    try:
        with closing(sqlite3.connect(temporary)) as db, db:
            db.execute(f"PRAGMA application_id={APPLICATION_ID}")
            db.execute(f"PRAGMA user_version={INDEX_SCHEMA}")
            db.executescript(INDEX_DDL)
            db.execute("INSERT INTO metadata VALUES (?, ?)", ("release", json.dumps(metadata, sort_keys=True)))
            for chunk in chunks:
                _add_chunk(db, chunk)
            db.execute("INSERT INTO terms(terms) VALUES ('optimize')")
        checksum = file_sha256(temporary)
        with closing(open_verified_index(temporary, checksum)) as db:
            release = read_release(db, checksum)
        os.replace(temporary, destination)
        return release
    except sqlite3.Error as exc:
        raise KnowledgeIndexError("Public knowledge index build failed. SQLite with FTS5 is required.") from exc
    finally:
        temporary.unlink(missing_ok=True)


def read_release(db: sqlite3.Connection, checksum: str) -> IndexRelease:
    row = db.execute("SELECT value FROM metadata WHERE key = 'release'").fetchone()
    if row is None:
        raise KnowledgeIndexError("Public knowledge release metadata is missing.")
    return IndexRelease.model_validate({**json.loads(row[0]), "index_sha256": checksum})


def open_verified_index(path: Path, expected_sha256: str, *, cross_thread: bool = False) -> sqlite3.Connection:
    """Open only a pinned immutable public artifact. The caller owns the connection."""
    db = None
    try:
        if not path.is_file() or not 0 < path.stat().st_size <= MAX_INDEX_BYTES or file_sha256(path) != expected_sha256:
            raise KnowledgeIndexError("Public knowledge index digest or size did not pass verification.")
        db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro&immutable=1",
                             uri=True, check_same_thread=not cross_thread)
        db.execute("PRAGMA query_only=ON")
        db.execute("PRAGMA trusted_schema=OFF")
        if (db.execute("PRAGMA application_id").fetchone()[0] != APPLICATION_ID
            or db.execute("PRAGMA user_version").fetchone()[0] != INDEX_SCHEMA
            or db.execute("PRAGMA quick_check").fetchall() != [("ok",)]):
            raise KnowledgeIndexError("Unrecognized or damaged knowledge index.")
        release = read_release(db, expected_sha256)
        if release.schema_version != INDEX_SCHEMA or release.chunk_schema_version != CHUNK_SCHEMA:
            raise KnowledgeIndexError("Knowledge index schema does not match the reader.")
        if release.retrieval != retrieval_configuration() or release.processing.get("projection") != "reviewed_original_summaries":
            raise KnowledgeIndexError("Release does not identify an approved public index.")
        rows = db.execute("SELECT id, source_id, language, eligibility, payload FROM chunks ORDER BY id").fetchall()
        chunks = [PublicChunk.model_validate_json(row[4]) for row in rows]
        logical = sha256_text("\n".join(chunk.model_dump_json() for chunk in chunks))
        if (any(row[:4] != (chunk.id, chunk.citation.source_id, chunk.language, chunk.eligibility)
                for row, chunk in zip(rows, chunks, strict=True))
            or len(rows) != release.chunk_count or logical != release.content_sha256
            or len({chunk.citation.source_id for chunk in chunks}) != release.source_count
            or db.execute("SELECT count(*) FROM terms").fetchone()[0] != len(rows)
            or dict(Counter(chunk.language for chunk in chunks)) != release.languages):
            raise KnowledgeIndexError("Public knowledge index content did not pass verification.")
        return db
    except (OSError, sqlite3.Error, ValidationError, ValueError, TypeError) as exc:
        if db is not None:
            db.close()
        if isinstance(exc, KnowledgeIndexError):
            raise
        raise KnowledgeIndexError("Could not verify the public knowledge index.") from exc
