"""Run source review commands from backend with python -m offline.agri_knowledge."""

import argparse
import hashlib
import json
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import perf_counter

from pydantic import ValidationError

from .acquire import AcquisitionError, acquire, read_artifact
from app.modules.assistant.knowledge_records.schema import DEFAULT_MANIFEST, Manifest, Source

DIRECTORY = Path(__file__).resolve().parent
ROOT = DIRECTORY.parent.parent.parent
LOCAL_ARTIFACTS = DIRECTORY / ".local"
PUBLIC_INDEX = LOCAL_ARTIFACTS / "public-v1.sqlite3"
PUBLIC_RELEASE = LOCAL_ARTIFACTS / "public-v1.release.json"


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


def _retrieval_command(args, manifest: Manifest) -> dict:
    if args.action == "extract-research":
        from .extraction import extract_research

        return extract_research(manifest, LOCAL_ARTIFACTS)

    from app.modules.assistant.knowledge_records.index import BuildReceipt, IndexRelease, build_public_index

    if args.action == "build-index":
        started = perf_counter()
        release = build_public_index(manifest, PUBLIC_INDEX)
        receipt = BuildReceipt(**release.model_dump(), built_at=datetime.now(timezone.utc))
        with NamedTemporaryFile(dir=PUBLIC_RELEASE.parent, delete=False) as staging:
            temporary = Path(staging.name)
            try:
                staging.write((receipt.model_dump_json(indent=2) + "\n").encode("utf-8"))
                staging.close()
                temporary.replace(PUBLIC_RELEASE)
            finally:
                temporary.unlink(missing_ok=True)
        return {**receipt.model_dump(mode="json"), "index_bytes": PUBLIC_INDEX.stat().st_size,
                "build_ms": (perf_counter() - started) * 1000}

    from app.modules.assistant.knowledge_records.retrieval import Filters, PublicRetriever

    payload = json.loads(PUBLIC_RELEASE.read_bytes())
    # Older local receipts can still drive the Phase 12.2 audit. Runtime deployment requires a new dated receipt.
    release = (BuildReceipt if "built_at" in payload else IndexRelease).model_validate(payload)
    if release.manifest_sha256 != hashlib.sha256(manifest.canonical_bytes()).hexdigest():
        raise ValueError("The public index does not match this manifest. Rebuild it before lookup or evaluation.")
    with PublicRetriever(PUBLIC_INDEX, release.index_sha256) as retriever:
        if args.action == "lookup":
            result = retriever.search(args.query, k=args.limit, filters=Filters(language=args.language))
            return {"query": result.original_query, "language": result.language, "status": result.status,
                    "requires": result.requires, "reason": result.reason,
                    "hits": [{"chunk": hit.chunk.model_dump(mode="json"), "applicability": hit.applicability,
                              "score": hit.score} for hit in result.hits]}

        from .evaluate import benchmark, evaluate, load_questions

        questions = load_questions(args.split, manifest)
        report = evaluate(retriever, manifest, questions)
    if args.benchmark:
        report["benchmark"] = benchmark(PUBLIC_INDEX, release.index_sha256, questions)
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("audit")
    register = actions.add_parser("register")
    register.add_argument("record", type=Path)
    download = actions.add_parser("acquire")
    download.add_argument("source_id")
    local_import = actions.add_parser("import")
    local_import.add_argument("source_id")
    local_import.add_argument("file", type=Path)
    actions.add_parser("extract-research")
    actions.add_parser("build-index")
    lookup = actions.add_parser("lookup")
    lookup.add_argument("query")
    lookup.add_argument("--limit", type=int, default=5)
    lookup.add_argument("--language", choices=("en", "hi"))
    evaluation = actions.add_parser("evaluate")
    evaluation.add_argument("--split", choices=("dev", "frozen"), required=True)
    evaluation.add_argument("--benchmark", action="store_true")
    args = parser.parse_args()
    try:
        manifest = Manifest.read(args.manifest)
        if args.action == "audit":
            print(json.dumps(audit(manifest, LOCAL_ARTIFACTS), ensure_ascii=False, indent=2))
        elif args.action in {"extract-research", "build-index", "lookup", "evaluate"}:
            print(json.dumps(_retrieval_command(args, manifest), ensure_ascii=False, indent=2))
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
    except ValueError as error:
        print(error, file=sys.stderr)
        return 1
    except OSError:
        print("Could not read or write source metadata.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
