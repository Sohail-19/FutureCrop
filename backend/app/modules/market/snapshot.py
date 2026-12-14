"""Read-only SQLite artifact primitives shared with the offline builder."""

import sqlite3
from contextlib import closing
from pathlib import Path

from .observations import DataError

SCHEMA_VERSION = 1


def open_snapshot(path: Path, *, check_same_thread: bool = True) -> sqlite3.Connection:
    # Do not create journals or require persistence on the host.
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro&immutable=1", uri=True,
                           check_same_thread=check_same_thread)


def verify_snapshot(path: Path, expected_id: str | None = None) -> str:
    with closing(open_snapshot(path)) as db:
        return verify_snapshot_connection(db, expected_id)


def verify_snapshot_connection(db: sqlite3.Connection, expected_id: str | None = None) -> str:
    version = db.execute("PRAGMA user_version").fetchone()[0]
    rows = db.execute("SELECT id, schema_version FROM dataset_versions LIMIT 2").fetchall()
    if (version != SCHEMA_VERSION or len(rows) != 1 or rows[0][1] != version
            or (expected_id and rows[0][0] != expected_id)
            or db.execute("PRAGMA quick_check").fetchall() != [("ok",)]
            or db.execute("PRAGMA foreign_key_check").fetchone()):
        raise DataError("Existing SQLite snapshot did not pass integrity verification.")
    return rows[0][0]
