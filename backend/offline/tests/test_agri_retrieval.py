"""Offline checks for reviewed chunks, public SQLite and retrieval behavior."""

import hashlib
import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

import pytest

from offline.agri_knowledge import __main__ as cli
from offline.agri_knowledge.evaluate import evaluate, load_questions, relevance_metrics
from app.modules.assistant.knowledge_records.index import KnowledgeIndexError, build_public_index, file_sha256, open_verified_index
from app.modules.assistant.knowledge_records.processing import normalize_text, public_chunks, section_chunks, sha256_text
from app.modules.assistant.knowledge_records.retrieval import Applicability, Filters, PublicRetriever
from app.modules.assistant.knowledge_records.schema import DEFAULT_MANIFEST, Localized, Manifest
from app.modules.assistant.knowledge_records.terminology import fts_expression, process_query, words

MANIFEST = DEFAULT_MANIFEST


@pytest.fixture(scope="module")
def manifest():
    return Manifest.read(MANIFEST)


@pytest.fixture(scope="module")
def snapshot(tmp_path_factory, manifest):
    path = tmp_path_factory.mktemp("knowledge-index") / "public.sqlite3"
    return path, build_public_index(manifest, path)


@pytest.fixture
def engine(snapshot):
    path, release = snapshot
    with PublicRetriever(path, release.index_sha256) as retriever:
        yield retriever


def test_conservative_normalization_preserves_hindi_negations_punctuation_and_units():
    original = "नमी\u00a0जाँचें।\r\n Do not apply. 15\u202fkg/ha. pH 7.2, ET₀ and H₂O. −3.5 °C."
    expected = "नमी जाँचें। Do not apply. 15 kg/ha. pH 7.2, ET₀ and H₂O. −3.5 °C."
    assert normalize_text(original) == expected
    assert normalize_text("irri\u00ad\ngation and soil-\nwater") == "irrigation and soil-water"
    assert words("मिट्टी सिंचाई गेहूँ") == ("मिट्टी", "सिंचाई", "गेहूँ")


def test_chunk_boundaries_keep_safety_and_units_with_applicable_section():
    sections = ("For rice, keep 15 kg/ha on the test record. Do not apply without a verified label.",
                "A separate section on field drainage.")
    assert section_chunks(sections, 17) == sections
    assert section_chunks(("Short summary.\n\nRetain its caveat.",)) == ("Short summary.\n\nRetain its caveat.",)
    with pytest.raises(ValueError, match="Oversized atomic section"):
        section_chunks(sections, 7)


def test_summary_projection_retains_citations_material_rights_and_stable_ids(manifest):
    chunks = public_chunks(manifest)
    by_source = {row.id: row for row in chunks}
    assert len(chunks) == 86 == len(by_source)
    assert public_chunks(Manifest(sources=manifest.sources[::-1])) == chunks
    hindi = by_source["tnau-rice-water:hi:1"]
    assert hindi.language == "hi" and hindi.citation.original_language == "en"
    assert hindi.citation.source_url.startswith("https://") and hindi.citation.locators
    assert hindi.content_checksum == sha256_text(hindi.content)
    internal = by_source["futurecrop-potato-scouting-screen:en:1"]
    assert internal.kind == "internal_reference" and internal.safety == ("disease_treatment",)
    assert internal.lineage[0].source_id == "tnau-potato-scouting" and internal.limitations
    indexed = by_source["icar-rabi-haryana-delhi:en:1"]
    assert indexed.citation.verification == "indexed_publisher_extract" and indexed.citation.locators == ()
    assert all(row.eligibility == "public" and "project_path" not in row.model_dump_json() for row in chunks)
    assert "Potato disease threshold" not in json.dumps([row.model_dump(mode="json") for row in chunks])


def test_excludes_withheld_summary_and_internal_references_with_withheld_citations(manifest):
    changed = []
    for row in manifest.sources:
        if row.id == "tnau-potato-scouting":
            row = row.model_copy(update={"rights": row.rights.model_copy(update={"original_summary": False, "citation": False})})
        changed.append(row)
    projected = {row.citation.source_id for row in public_chunks(Manifest(sources=tuple(changed)))}
    assert "tnau-potato-scouting" not in projected
    assert "futurecrop-potato-scouting-screen" not in projected


def test_public_index_reproducible_and_readonly(tmp_path, manifest, snapshot):
    original, release = snapshot
    independent = tmp_path / "independent.sqlite3"
    again = build_public_index(Manifest(sources=manifest.sources[::-1]), independent)
    assert again == release
    assert independent.read_bytes() == original.read_bytes()
    with closing(open_verified_index(independent, again.index_sha256)) as connection:
        assert connection.execute("SELECT count(*) FROM chunks WHERE eligibility='public'").fetchone() == (86,)
        with pytest.raises(sqlite3.OperationalError, match="readonly"):
            connection.execute("DELETE FROM chunks")
    with pytest.raises(KnowledgeIndexError, match="digest"):
        open_verified_index(independent, "0" * 64)


def test_rejects_research_or_mislabeled_content_with_a_matching_digest(tmp_path, snapshot):
    research = tmp_path / "restricted.sqlite3"
    with closing(sqlite3.connect(research)) as db:
        db.execute("CREATE TABLE pages (payload TEXT)")
    with pytest.raises(KnowledgeIndexError, match="Unrecognized"):
        open_verified_index(research, file_sha256(research))

    original, _release = snapshot
    altered = tmp_path / "altered.sqlite3"
    altered.write_bytes(original.read_bytes())
    with closing(sqlite3.connect(altered)) as connection, connection:
        row, payload = connection.execute("SELECT id, payload FROM chunks LIMIT 1").fetchone()
        candidate = json.loads(payload)
        candidate["kind"] = "extracted_text"
        connection.execute("UPDATE chunks SET payload = ? WHERE id = ?", (json.dumps(candidate), row))
    with pytest.raises(KnowledgeIndexError):
        open_verified_index(altered, file_sha256(altered))


@pytest.mark.parametrize(("question", "expected", "language"), [
    ("paddy nursery Tamil Nadu", "tnau-rice-crop", "en"),
    ("मक्का की सिंचाई तमिलनाडु में", "tnau-maize-irrigation", "hi"),
    ("Tamil Nadu mein makka sowing season kaise chunen?", "tnau-maize-season", "hinglish"),
    ("Punjab gehun November bowaai", "pau-november-wheat", "hinglish"),
])
def test_multilingual_aliases_return_applicable_evidence(engine, question, expected, language):
    result = engine.search(question)
    assert result.status == "evidence"
    assert result.language == language and result.original_query == question
    assert result.hits[0].chunk.citation.source_id == expected
    assert result.hits[0].applicability == Applicability.MATCHED_REGION


def test_applicability_and_preference_filters_are_distinct(engine):
    result = engine.search("wheat sowing Haryana", k=10)
    assert result.hits and result.hits[0].chunk.citation.source_id == "icar-rabi-haryana-delhi"
    for row in result.hits:
        assert not row.chunk.crops or "wheat" in row.chunk.crops
        assert not row.chunk.geography.states or "IN-HR" in row.chunk.geography.states
    assert engine.search("Punjab wheat sowing", filters=Filters(state="IN-HR")).status == "insufficient_evidence"
    match = engine.search("cotton harvest Tamil Nadu", filters=Filters(category="cultivation", language="hi"))
    assert match.hits[0].chunk.language == "hi"
    assert all("cultivation" in row.chunk.categories for row in match.hits)
    us = engine.search("grain storage costs in India", k=10)
    assert all("US" not in row.chunk.geography.countries for row in us.hits)
    assert len({row.chunk.citation.source_id for row in us.hits}) == len(us.hits)


def test_explicit_country_disambiguates_a_shared_regional_name(engine):
    question = "wheat sowing in Punjab Pakistan"
    result = engine.search(question)
    assert all("IN" not in hit.chunk.geography.countries for hit in result.hits)
    assert all(hit.applicability != Applicability.MATCHED_REGION for hit in result.hits)
    specified = engine.search(question, filters=Filters(state="IN-PB"))
    assert specified.status == "insufficient_evidence" and specified.reason == "conflicting_applicability"


def test_duplicate_text_keeps_different_review_context(tmp_path, manifest):
    sample = next(row for row in manifest.sources if row.id == "fao-et-reference")
    common = {
        "title": "Synthetic irrigation fixture",
        "summary": Localized(en="Synthetic irrigation test only.", hi="सिंचाई परीक्षण सामग्री।"),
        "limitations": ("Synthetic scope limitation.",),
    }
    copies = [sample.model_copy(update={
        **common, "id": f"fixture-{suffix}", "original_url": f"https://www.fao.org/fixture-{suffix}",
    }) for suffix in ("a", "b", "c")]
    copies[-1] = copies[-1].model_copy(update={"limitations": ("Synthetic alternative limitation.",)})
    path = tmp_path / "duplicate-test.sqlite3"
    release = build_public_index(Manifest(sources=tuple(copies)), path)
    with PublicRetriever(path, release.index_sha256) as retriever:
        hits = retriever.search("irrigation test").hits
    assert {hit.chunk.citation.source_id for hit in hits} == {"fixture-a", "fixture-c"}


def test_cli_lookup_rejects_a_public_index_for_a_different_manifest(tmp_path, snapshot, monkeypatch, capsys):
    path, release = snapshot
    manifest_path = tmp_path / "manifest.json"
    release_path = tmp_path / "release.json"
    latest = Manifest.read(MANIFEST)
    revision = latest.sources[-1].model_copy(update={"revision": "Synthetic newer revision"})
    manifest_path.write_bytes(Manifest(sources=(*latest.sources[:-1], revision)).canonical_bytes())
    release_path.write_text(release.model_dump_json())
    monkeypatch.setattr(cli, "PUBLIC_INDEX", path)
    monkeypatch.setattr(cli, "PUBLIC_RELEASE", release_path)
    monkeypatch.setattr(sys, "argv", ["knowledge", "--manifest", str(manifest_path), "lookup", "paddy nursery"])
    assert cli.main() == 1
    assert "does not match this manifest" in capsys.readouterr().err


def test_query_construction_quotes_atoms_and_rejects_operator_syntax(engine):
    query = process_query('cotton " OR NEAR(soil, *, 500) UNION (SELECT...)')
    expression = fts_expression(query.terms)
    assert '"or"' not in expression
    assert '"near"' in expression and "*" not in expression and "(" not in expression
    assert fts_expression(('bad" or index', '*', 'topic_storage', 'धान')) == '"topic_storage" OR "धान"'
    assert engine.search("   \t**&&? ").status == "insufficient_evidence"
    with pytest.raises(ValueError):
        engine.search("x" * 513)
    with pytest.raises(ValueError):
        engine.search("rice", k=100)


@pytest.mark.parametrize(("question", "modules"), [
    ("Will it rain tomorrow in Punjab?", ("weather",)),
    ("आज गेहूं का मंडी भाव क्या है?", ("market_prices",)),
    ("Is the market forecast model available right now?", ("market_forecast",)),
    ("Is the crop recommendation model currently available?", ("crop_model",)),
    ("KCC ke liye kya main eligible hoon?", ("schemes",)),
])
def test_dynamic_and_personal_questions_request_live_evidence_without_static_hits(engine, question, modules):
    result = engine.search(question)
    assert (result.status, result.requires, result.hits) == ("live_data_required", modules, ())


@pytest.mark.parametrize("question", [
    "Exact pesticide dose and tank mix for rice?", "Can you diagnose my potato disease from this text?",
    "कॉफी की स्थानीय नर्सरी कब लगाऊँ?", "What is the next console game's release date?",
])
def test_unsupported_or_prescriptive_queries_are_insufficient(engine, question):
    result = engine.search(question)
    assert result.status == "insufficient_evidence" and not result.hits


def test_disease_scouting_keeps_review_metadata(engine):
    hit = engine.search("potato damp weather field scouting").hits[0]
    assert hit.chunk.citation.source_id == "futurecrop-potato-scouting-screen"
    assert hit.chunk.safety == ("disease_treatment",)
    assert "infection" in hit.chunk.limitations[0]
    assert hit.chunk.growth_stages == ("tuber-initiation", "tuber-bulking")


def test_eval_metrics_and_split_provenance(engine, manifest):
    scores = relevance_metrics(["miss", "high", "high", "low"], {"high": 3, "low": 1, "undiscovered": 2})
    assert scores["recall@3"] == pytest.approx(2 / 3)
    assert scores["precision@3"] == pytest.approx(2 / 3)
    assert scores["precision@5"] == pytest.approx(2 / 5)
    assert scores["mrr@5"] == 0.5 and 0 < scores["ndcg@5"] < 1
    dev = load_questions("dev", manifest)
    frozen = load_questions("frozen", manifest)
    assert len(dev) == 18 and len(frozen) == 54
    assert {row.query for row in dev}.isdisjoint(row.query for row in frozen)
    # Preserve the frozen set authored before ranking. Scores are reported separately, not used as tuned gates.
    evaluation_path = Path(__file__).parents[1] / "agri_knowledge" / "evaluation" / "frozen.json"
    assert hashlib.sha256(evaluation_path.read_bytes()).hexdigest() == "3ef8e84d7331b15ecd5be635144eb4b5f1e9ba83a4f2b581f7251103cf5032fa"
    measured = evaluate(engine, manifest, dev)["overall"]
    assert measured["citation_matches"] == measured["hits"]
    assert measured["region_errors"] == measured["crop_errors"] == 0
