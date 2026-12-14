"""Run source review commands from backend with python -m offline.agri_knowledge."""

import argparse
import json
import sys
from collections import Counter
from pathlib import Path
from tempfile import NamedTemporaryFile

from pydantic import ValidationError

from .acquire import AcquisitionError, acquire, read_artifact
from .schema import Manifest, Source

DIRECTORY = Path(__file__).resolve().parent
ROOT = DIRECTORY.parent.parent.parent
LOCAL_ARTIFACTS = DIRECTORY / ".local"


def audit(manifest: Manifest, artifact_root: Path) -> dict:
    sources = manifest.sources
    official = tuple(source for source in sources if source.origin == "official_document")
    artifacts = {}
    for source in sources:
        if source.project_path and not (ROOT / source.project_path).is_file():
            raise AcquisitionError(f"Missing project reference for {source.id}.")
        receipt = read_artifact(source, artifact_root)
        if receipt is not None:
            artifacts[source.id] = {**receipt.model_dump(mode="json"), "local_ref": f"{source.id}/{receipt.filename}"}
    checksums = Counter(record["sha256"] for record in artifacts.values())
    return {
        "records": len(sources),
        "verified_official_sources": len(official),
        "reused_project_references": len(sources) - len(official),
        "official_languages": dict(sorted(Counter(source.language for source in official).items())),
        "official_verification_methods": dict(sorted(Counter(source.verification for source in official).items())),
        "authoritative_translations": sum(len(source.translations) for source in official),
        "geographic_scopes": dict(sorted(Counter(source.geography.scope for source in sources).items())),
        "countries": sorted({country for source in sources for country in source.geography.countries}),
        "states": sorted({state for source in sources for state in source.geography.states}),
        "crops": dict(sorted(Counter(crop for source in sources for crop in source.crops).items())),
        "categories": dict(sorted(Counter(category for source in sources for category in source.categories).items())),
        "official_dated_to_day": sum(source.publication_date is not None for source in official),
        "official_year_only": sum(source.publication_date is None and source.publication_year is not None for source in official),
        "official_undated": sum(source.publication_date is None and source.publication_year is None for source in official),
        "official_without_revision": sum(source.revision is None for source in official),
        "verified_dates": sorted({source.verified_on.isoformat() for source in official}),
        "public_citations": sum("citation" in source.public_material() for source in official),
        "public_original_summaries": sum("original_summary" in source.public_material() for source in sources),
        "public_raw_documents": sum("raw_document" in source.public_material() for source in official),
        "public_extracted_passages": sum("extracted_passages" in source.public_material() for source in official),
        "local_research_eligible": sum(source.rights.local_research for source in official),
        "acquired_documents": len(artifacts),
        "artifact_bytes": sum(record["byte_count"] for record in artifacts.values()),
        "duplicate_artifact_digests": sorted(checksum for checksum, count in checksums.items() if count > 1),
        "artifacts": dict(sorted(artifacts.items())),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=DIRECTORY / "sources.json")
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("audit")
    register = actions.add_parser("register")
    register.add_argument("record", type=Path)
    download = actions.add_parser("acquire")
    download.add_argument("source_id")
    local_import = actions.add_parser("import")
    local_import.add_argument("source_id")
    local_import.add_argument("file", type=Path)
    args = parser.parse_args()
    try:
        manifest = Manifest.read(args.manifest)
        if args.action == "audit":
            print(json.dumps(audit(manifest, LOCAL_ARTIFACTS), ensure_ascii=False, indent=2))
        elif args.action == "register":
            source = Source.model_validate_json(args.record.read_bytes())
            updated = Manifest(sources=(*manifest.sources, source))
            with NamedTemporaryFile(dir=args.manifest.parent, delete=False) as staging:
                temporary = Path(staging.name)
                try:
                    staging.write(updated.canonical_bytes())
                    staging.close()
                    temporary.replace(args.manifest)
                finally:
                    temporary.unlink(missing_ok=True)
            print(f"Registered {source.id}.")
        else:
            source = next((row for row in manifest.sources if row.id == args.source_id), None)
            if source is None:
                raise AcquisitionError("Unknown source identifier.")
            receipt, written = acquire(source, LOCAL_ARTIFACTS, import_path=getattr(args, "file", None))
            print(json.dumps({"status": "acquired" if written else "already_present",
                              **receipt.model_dump(mode="json")}, indent=2))
    except AcquisitionError as error:
        print(error, file=sys.stderr)
        return 1
    except ValidationError:
        print("Source metadata is invalid. Check the metadata contract and registered provenance.", file=sys.stderr)
        return 1
    except OSError:
        print("Could not read or write source metadata.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
