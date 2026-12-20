"""Synthetic documents and isolated HTTP fixtures for the offline source workflow."""

import hashlib
import json
import sys
from pathlib import Path

import httpx
import pytest
from pydantic import ValidationError

from offline.agri_knowledge.__main__ import audit, main
from offline.agri_knowledge.acquire import AcquisitionError, acquire
from app.modules.assistant.knowledge_records.schema import DEFAULT_MANIFEST, Manifest, Source

MANIFEST = DEFAULT_MANIFEST
PDF = b"%PDF-1.4\nSynthetic test payload only.\n%%EOF\n"
HTML = b"<!doctype html><html><title>Synthetic test fixture only</title></html>"


def reviewed(**changes):
    return dict(
        id="fixture-manual", title="Synthetic test reference",
        publisher="Fixture publisher", origin="official_document",
        original_url="https://www.fao.org/fixture-manual.pdf", document_type="manual",
        verified_on="2026-12-15", language="en",
        geography={"scope": "state", "countries": ["IN"], "states": ["IN-TN"]}, crops=["rice"],
        categories=["soil_nutrients"], rights={
            "citation": True, "original_summary": True, "local_research": True,
            "raw_redistribution": "conditional", "public_passages": "unknown",
            "basis": "Synthetic permission fixture.",
            "evidence_url": "https://www.fao.org/test-fixture-terms",
        },
        locators=[{"page": 2, "heading": "Synthetic section"}],
        limitations=["Fixture only."], summary={"en": "Test fixture.", "hi": "परीक्षण सामग्री।"},
        review_status="educational", artifact_format="pdf",
    ) | changes


def mocked(response):
    return httpx.MockTransport(lambda request: response)


def mock_pdf(body=PDF, **headers):
    return mocked(httpx.Response(200, content=body, headers={"content-type": "application/pdf"} | headers))


@pytest.mark.parametrize("url", [
    "http://www.fao.org/manual.pdf", "https://www.fao.org:443/manual.pdf",
    "https://www.fao.org@127.0.0.1/manual.pdf", "https://www.fao.org.evil.invalid/manual.pdf",
    "https://[::1]/manual.pdf", "https://www.fao.org/%2e%2e/unknown",
    "https://www.fao.org/manual.pdf?api_key=synthetic", "https://www.fao.org/\\example",
])
def test_rejects_unsafe_or_unregistered_url(url):
    with pytest.raises(ValidationError):
        Source.model_validate(reviewed(original_url=url))


@pytest.mark.parametrize("changes", [
    {"publisher": ""}, {"original_url": None}, {"locators": [{}]},
    {"language": "hinglish"}, {"geography": {"scope": "state", "countries": ["IN"]}},
    {"geography": {"scope": "unknown", "states": ["IN-TN"]}},
    {"publication_date": "2026-12-16"}, {"safety": ["pesticides"]},
    {"summary": {"en": "fixture"}},
    {"translations": [{"language": "en", "url": "https://www.fao.org/fixture"}]},
])
def test_rejects_missing_or_inconsistent_metadata(changes):
    with pytest.raises(ValidationError):
        Source.model_validate(reviewed(**changes))


def test_language_scope_and_educational_forms_stay_distinct():
    source = Source.model_validate(reviewed(
        language="hi", translations=[{"language": "en", "url": "https://www.fao.org/fixture-english"}],
        seasons=["kharif"], growth_stages=["establishment"],
    ))
    assert (source.language, source.translations[0].language) == ("hi", "en")
    assert source.geography.states == ("IN-TN",)
    assert source.public_material() == ("citation", "original_summary")
    assert source.rights.local_research
    assert source.locators[0].page == 2


def test_manifest_rejects_duplicate_id_url_and_pinned_digest():
    first = reviewed(expected_sha256="a" * 64)
    with pytest.raises(ValidationError, match="Duplicate source identifier"):
        Manifest.model_validate({"sources": [first, first]})
    with pytest.raises(ValidationError, match="Duplicate source URL"):
        Manifest.model_validate({"sources": [first, reviewed(id="fixture-other",
                                original_url=first["original_url"] + "#page=2")]})
    with pytest.raises(ValidationError, match="pinned checksum"):
        Manifest.model_validate({"sources": [first, reviewed(id="fixture-other", expected_sha256="a" * 64,
                                original_url="https://www.fao.org/fixture-other.pdf")]})


def test_project_links_exclude_profiles_and_require_registered_evidence():
    internal = reviewed(
        id="fixture-project", origin="project_reference", document_type="project_reference",
        artifact_format=None, original_url=None, evidence_ids=["fixture-manual"], verification="project_review",
        project_path="backend/app/modules/profiles/storage.py",
    )
    internal["rights"]["local_research"] = False
    with pytest.raises(ValidationError, match="reviewed public path"):
        Source.model_validate(internal)
    internal["project_path"] = "docs/CROP_SOIL_GUIDANCE.md"
    with pytest.raises(ValidationError, match="registered official documents"):
        Manifest.model_validate({"sources": [internal]})
    manifest = Manifest.model_validate({"sources": [internal, reviewed()]})
    assert audit(manifest, Path("/nonexistent"))["reused_project_references"] == 1
    with pytest.raises(ValidationError):
        Source.model_validate(reviewed(profile_id="fixture-owner"))


def test_download_is_pinned_and_repeat_makes_no_request(tmp_path):
    source = Source.model_validate(reviewed(expected_sha256=hashlib.sha256(PDF).hexdigest()))
    seen = []

    def respond(request):
        seen.append(request)
        return httpx.Response(200, content=PDF, headers={"content-type": "application/pdf"})

    with httpx.MockTransport(respond) as transport:
        first, written = acquire(source, tmp_path, transport=transport)
        again, rewritten = acquire(source, tmp_path, transport=transport)
    assert written and not rewritten and first == again
    assert len(seen) == 1 and "authorization" not in seen[0].headers
    assert first.byte_count == len(PDF) and first.retrieved_at.tzinfo is not None
    assert (tmp_path / source.id / first.filename).read_bytes() == PDF
    (tmp_path / source.id / first.filename).write_bytes(PDF + b"tampered")
    with pytest.raises(AcquisitionError, match="checksum"):
        acquire(source, tmp_path, transport=mock_pdf())


def test_acquires_html_snapshot_without_parsing_active_contents(tmp_path):
    source = Source.model_validate(reviewed(artifact_format="html"))
    receipt, written = acquire(source, tmp_path, transport=mocked(
        httpx.Response(200, content=HTML, headers={"content-type": "text/html; charset=utf-8"}),
    ))
    assert written and receipt.filename == "source.html"


@pytest.mark.parametrize(("response", "match"), [
    (httpx.Response(302, headers={"location": "https://www.fao.org/other.pdf"}), "HTTP 302"),
    (httpx.Response(429), "HTTP 429"),
    (httpx.Response(200, content=PDF, headers={"content-type": "application/zip"}), "content type"),
    (httpx.Response(200, content=HTML, headers={"content-type": "application/pdf"}), "signature"),
    (httpx.Response(200, content=b"%PDF-1.4\nTruncated", headers={"content-type": "application/pdf"}), "incomplete"),
    (httpx.Response(200, content=PDF, headers={"content-type": "application/pdf", "content-length": "500"}), "incomplete"),
])
def test_failed_responses_do_not_publish_partial_artifacts(tmp_path, response, match):
    source = Source.model_validate(reviewed())
    with pytest.raises(AcquisitionError, match=match):
        acquire(source, tmp_path, transport=mocked(response))
    assert not list(tmp_path.iterdir())


def test_timeout_and_bounded_stream_leave_no_partial_artifact(tmp_path):
    source = Source.model_validate(reviewed())

    def timeout(request):
        raise httpx.ReadTimeout("Synthetic provider detail", request=request)

    class Stream(httpx.SyncByteStream):
        def __iter__(self):
            yield PDF
            yield b"b" * 4096

    with pytest.raises(AcquisitionError, match="Publisher connection failed"):
        acquire(source, tmp_path, transport=httpx.MockTransport(timeout))
    response = httpx.Response(200, stream=Stream(), headers={"content-type": "application/pdf"})
    with pytest.raises(AcquisitionError, match="byte limit"):
        acquire(source, tmp_path, byte_limit=64, transport=mocked(response))
    assert not list(tmp_path.iterdir())


def test_local_import_requires_reviewed_pin_and_valid_document(tmp_path):
    path = tmp_path / "verified-input"
    path.write_bytes(PDF)
    store = tmp_path / "store"
    with pytest.raises(AcquisitionError, match="requires a reviewed"):
        acquire(Source.model_validate(reviewed()), store, import_path=path)
    source = Source.model_validate(reviewed(expected_sha256=hashlib.sha256(PDF).hexdigest()))
    with pytest.raises(AcquisitionError, match="byte limit"):
        acquire(source, store, import_path=path, byte_limit=4)
    result, written = acquire(source, store, import_path=path)
    assert result.method == "verified_import" and written


def test_restricted_source_cannot_acquire(tmp_path):
    data = reviewed()
    data["rights"]["local_research"] = False
    source = Source.model_validate(data)
    with pytest.raises(AcquisitionError, match="withheld"):
        acquire(source, tmp_path, transport=mock_pdf())
    assert not list(tmp_path.iterdir())


def test_audit_detects_same_bytes_on_distinct_publisher_urls(tmp_path):
    first = Source.model_validate(reviewed())
    second = Source.model_validate(reviewed(id="duplicate-body", original_url="https://www.fao.org/second.pdf"))
    acquire(first, tmp_path, transport=mock_pdf())
    acquire(second, tmp_path, transport=mock_pdf())
    report = audit(Manifest(sources=(first, second)), tmp_path)
    assert report["duplicate_artifact_digests"] == [hashlib.sha256(PDF).hexdigest()]
    assert report["acquired_documents"] == 2


def test_checked_in_manifest_is_reproducible_and_offline(tmp_path):
    manifest = Manifest.read(MANIFEST)
    # The approved manifest can spell out the default publisher verification.
    # Release hashes are calculated from the validated canonical representation.
    original = json.loads(MANIFEST.read_bytes())
    for source in original["sources"]:
        if source.get("verification") == "publisher_page":
            source.pop("verification")
    canonical = manifest.canonical_bytes()
    assert json.loads(canonical) == original
    assert Manifest.model_validate_json(canonical) == manifest
    assert Manifest(sources=manifest.sources[::-1]).canonical_bytes() == canonical
    assert len(manifest.sources) == 43
    report = audit(manifest, tmp_path)
    assert len(report["crops"]) == 7 and len(report["categories"]) == 6
    assert report["official_languages"]["hi"] >= 1
    assert report["public_raw_documents"] == report["public_extracted_passages"] == 0
    assert report["acquired_documents"] == 0


def test_cli_register_writes_canonical_manifest_and_rejects_repeats(monkeypatch, tmp_path):
    manifest = tmp_path / "manifest.json"
    manifest.write_bytes(Manifest(sources=(Source.model_validate(reviewed()),)).canonical_bytes())
    record = tmp_path / "source.json"
    record.write_text(json.dumps(reviewed(id="fixture-addition", original_url="https://www.fao.org/second.pdf")))
    monkeypatch.setattr(sys, "argv", ["knowledge", "--manifest", str(manifest), "register", str(record)])
    assert main() == 0
    registered = manifest.read_bytes()
    assert Manifest.read(manifest).canonical_bytes() == registered
    assert [source.id for source in Manifest.read(manifest).sources] == ["fixture-addition", "fixture-manual"]
    assert main() == 1
    assert manifest.read_bytes() == registered
