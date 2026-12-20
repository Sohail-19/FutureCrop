"""Offline tests for authenticated answer narration and the Gemini Interactions contract."""

import asyncio
import base64
import io
import json
import wave
from datetime import date, datetime, timezone
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from firebase_admin import auth, firestore_async

from app.modules.assistant import speech
from app.modules.assistant.chat import ChatFailure
from app.modules.assistant.chat_contracts import ChatAnswer, ChatRequest
from app.modules.assistant.module_contracts import ModuleEvidence, ModuleFact
from test_assistant_chat import KEY, make_client, send  # noqa: F401
from test_assistant_knowledge import AUTH, ORIGIN, fixture_identity, released_index  # noqa: F401
from test_assistant_sessions import BASE, FakeFirestore, created

PATH = "/api/v1/assistant/chat/speech"
MODEL = "gemini-3.8-flash-tts"


def wav_data(rate=24_000):
    raw = io.BytesIO()
    with wave.open(raw, "wb") as stream:
        stream.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        stream.writeframes(b"\0\0" * 8)
    return base64.b64encode(raw.getvalue()).decode()


def audio_reply(encoded=None):
    return {"steps": [{"type": "model_output", "content": [{
        "type": "audio", "mime_type": "audio/wav", "data": encoded or wav_data(),
    }]}]}


@pytest.fixture
def tts_client(make_client, monkeypatch):
    def open_client(response=None, **settings):
        client, _ = make_client(**({"gemini_tts_model": MODEL} | settings))
        calls = []

        def transport(request):
            assert request.url == "https://generativelanguage.googleapis.com/v1beta/interactions"
            assert request.headers["x-goog-api-key"] == KEY
            assert "authorization" not in request.headers
            calls.append(json.loads(request.content))
            return response(request) if response else httpx.Response(200, json=audio_reply())

        provider = speech.GeminiSpeech
        monkeypatch.setattr(speech, "GeminiSpeech", lambda key, model: provider(key, model, httpx.MockTransport(transport)))
        monkeypatch.setattr(auth, "verify_id_token", lambda token, **kw: (
            {"uid": "second-test-owner", "email": None} if token == "second.knowledge.fixture"
            else fixture_identity(token, **kw)
        ))
        return client, calls
    return open_client


def test_only_owner_can_request_answer_audio_and_no_speech_runs_during_chat(tts_client):
    client, calls = tts_client()
    question = "What does a Soil Health Card tell me?"
    with client:
        answer = send(client, question).json()
        handle = answer["narration_id"]
        body = {"narration_id": handle, "privacy_acknowledged": True}
        assert not calls
        assert client.post(PATH, json=body).status_code == 401
        assert client.post(PATH, headers={"Authorization": "Bearer second.knowledge.fixture"}, json=body).status_code == 404
        assert client.post(PATH, headers=AUTH, json={**body, "text": "private-sentinel"}).status_code == 422
        assert client.post(PATH, headers=AUTH, json={**body, "privacy_acknowledged": False}).status_code == 422
        assert not calls
        response = client.post(PATH, headers={**AUTH, "Origin": ORIGIN}, json=body)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["access-control-allow-origin"] == ORIGIN
        assert response.json() == {"audio_base64": wav_data()}
        assert client.options(PATH, headers={
            "Origin": ORIGIN, "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        }).status_code == 200
    payload, = calls
    assert payload["model"] == MODEL and payload["store"] is False
    part, = payload["input"][0]["content"]
    assert part["text"] == "\n".join(dict.fromkeys([
        *(part for claim in answer["claims"] for part in (claim["text"], *claim["limitations"])), *([answer["message"]] if answer["message"] else []),
    ]))
    assert payload["response_format"] == {"type": "audio", "mime_type": "audio/wav"}
    for value in (question, handle, "test-owner-private-sentinel", "synthetic@example.test", "citation_ids"):
        assert value not in json.dumps(payload)


@pytest.mark.parametrize(("model", "eligibility"), [("", False), ("unreviewed", False), ("gemini-3.8-flash-lite-tts", True)])
def test_exact_model_allowlist_keeps_listen_available_and_reports_unconfigured(tts_client, model, eligibility):
    client, calls = tts_client(gemini_tts_model=model)
    with client:
        answer = send(client).json()
        assert answer.get("narration_id")
        if not eligibility:
            response = client.post(PATH, headers=AUTH, json={
                "narration_id": answer["narration_id"], "privacy_acknowledged": True,
            })
            assert response.status_code == 503
            assert response.headers["x-assistant-error"] == "provider-configuration"
    assert not calls


def test_personalized_and_module_answers_each_receive_gemini_narration(tts_client):
    client, calls = tts_client()
    with client:
        farm = send(client, "What does a Soil Health Card tell me?", use_farm_context=True).json()
        tools = send(client, "What does a Soil Health Card tell me?", tools={}).json()
        private = send(client, "My email is private-sentinel@example.test. Tell me about soil testing.").json()
        assert farm.get("narration_id")
        assert tools.get("narration_id")
        assert private["status"] == "privacy" and private.get("narration_id")
        assert all("speech_fallback" not in answer for answer in (farm, tools, private))
    assert not calls  # Chat generation does not automatically invoke TTS.


@pytest.mark.parametrize("saved", [False, True])
def test_every_followup_gets_a_separate_narration_grant(tts_client, monkeypatch, saved):
    client, calls = tts_client(firestore_enabled=saved)
    storage = FakeFirestore()
    monkeypatch.setattr(firestore_async, "client", lambda **kwargs: storage)
    monkeypatch.setattr(firestore_async, "async_transactional", storage.transactional)
    questions = ["What does a Soil Health Card tell me?", "What does it tell me about wheat?"]
    with client:
        key, conversation = ("conversation_id", created(client)) if saved else ("temporary_id", str(uuid4()))
        mode = {key: conversation}
        replies = [send(client, question, **mode).json() for question in questions]
        assert replies[1]["status"] == "answered"
        assert replies[1]["context"]["provenance"] == {"topic": "conversation", "crop": "current"}
        handles = [reply["narration_id"] for reply in replies]
        assert handles[0] != handles[1]
        if saved:
            url = f"{BASE}/{conversation}"
            turns = client.get(url, headers=AUTH).json()["turns"]
            assert len(turns) == 2
            assert all(turn["answer"].get("narration_id") for turn in turns)
            assert all(b"narration_id" not in row.get("transcript", b"") for row in storage.rows.values())
        for handle in handles:
            assert client.post(PATH, headers=AUTH, json={
                "narration_id": handle, "privacy_acknowledged": True,
            }).status_code == 200
    for call, reply in zip(calls, replies, strict=True):
        text = call["input"][0]["content"][0]["text"]
        assert text and (reply["message"] is None or reply["message"] in text)
        serialized = json.dumps(call)
        assert all(value not in serialized for value in (*questions, *handles, conversation, "test-owner-private-sentinel"))


def test_clarification_personalized_and_module_answers_are_narratable(tts_client):
    client, calls = tts_client()
    client.app.state.assistant_speech._gate.limits = speech.Limits(user_minute=20, global_minute=30, global_day=100)
    with client:
        chat = {"temporary_id": str(uuid4())}
        send(client, "What soil is suitable for crops?", **chat)
        clarification = send(client, "What does it tell me?", **chat).json()
        crop = send(client, "Assess crop suitability for wheat in Haryana in Rabi", **chat).json()
        assert clarification["status"] == "clarification" and clarification.get("narration_id")
        assert crop["tool_results"][0]["operation"] == "crop.suitability" and crop.get("narration_id")

        second_chat = {"temporary_id": str(uuid4())}
        send(client, "I grow wheat in Punjab.", **second_chat)
        personal = send(client, "What soil is suitable for it?", **second_chat).json()
        assert personal["status"] == "answered" and personal.get("narration_id")
        assert {"crop": "conversation", "state": "conversation"}.items() <= personal["context"]["provenance"].items()
        service = client.app.state.assistant_speech
        for index, reply in enumerate((clarification, crop, personal)):
            if index:
                service._gate.users.clear()
                service._gate.provider_calls.clear()
            response = client.post(PATH, headers=AUTH, json={"narration_id": reply["narration_id"], "privacy_acknowledged": True})
            assert response.status_code == 200, (index, response.status_code, response.headers.get("retry-after"), response.headers.get("x-assistant-error"))
    assert len(calls) == 3
    sent_text = [call["input"][0]["content"][0]["text"] for call in calls]
    assert any("suitability" in value.lower() or "wheat" in value.lower() for value in sent_text)
    assert all("private-sentinel" not in value for value in sent_text)


def test_provider_quota_and_cooldown_do_not_retry(tts_client):
    client, calls = tts_client(lambda request: httpx.Response(429, headers={"Retry-After": "18"}, text="provider-sentinel"))
    with client:
        handle = send(client).json()["narration_id"]
        body = {"narration_id": handle, "privacy_acknowledged": True}
        for _ in range(3):
            reply = client.post(PATH, headers=AUTH, json=body)
            assert reply.status_code == 429 and reply.headers["retry-after"] == "18"
            assert reply.headers["x-assistant-error"] == "provider-quota"
            assert "provider-sentinel" not in reply.text
    assert len(calls) == 1


@pytest.mark.parametrize("payload", [
    {"steps": []}, audio_reply("not base64"), audio_reply(wav_data(rate=16_000)),
    {"steps": [{"type": "model_output", "content": [{"type": "audio", "mime_type": "text/html", "data": "example"}]}]},
])
def test_provider_response_rejects_invalid_audio(payload):
    with pytest.raises(ChatFailure) as error:
        speech._read_audio(bytearray(json.dumps(payload).encode()))
    assert error.value.status == 502


@pytest.mark.parametrize(("language", "sentence", "style_hint"), [
    ("en", "Check the soil before applying 15 mm of water.", "Indian English"),
    ("hi", "सिंचाई से पहले खेत की जाँच करें।", "natural Hindi"),
    ("hinglish", "Mitti dekh kar 15 mm paani ka faisla lein.", "Roman Hindi"),
])
def test_language_uses_fixed_style_and_preserves_numbers_units_and_warnings(language, sentence, style_hint):
    calls = []

    def transport(request):
        calls.append(json.loads(request.content))
        return httpx.Response(200, json=audio_reply())

    async def generate():
        provider = speech.GeminiSpeech(KEY, MODEL, httpx.MockTransport(transport))
        try:
            return await provider.generate(sentence, language)
        finally:
            await provider.close()

    audio = asyncio.run(generate())
    assert audio.audio_base64 == wav_data()
    part = calls[0]["input"][0]["content"][0]
    assert part["text"] == sentence
    assert style_hint in part["annotations"][0]["style"]


@pytest.mark.parametrize(("provider_status", "expected_status", "category"), [
    (400, 503, "provider-configuration"),
    (401, 503, "provider-configuration"),
    (403, 503, "provider-configuration"),
    (404, 503, "provider-unavailable"),
    (503, 503, "provider-unavailable"),
])
def test_provider_failures_are_categorized_without_returning_upstream_bodies(
    tts_client, provider_status, expected_status, category,
):
    client, _ = tts_client(lambda request: httpx.Response(provider_status, text="synthetic-provider-secret"))
    with client:
        handle = send(client).json()["narration_id"]
        response = client.post(PATH, headers=AUTH, json={
            "narration_id": handle, "privacy_acknowledged": True,
        })
    assert response.status_code == expected_status
    assert response.headers["x-assistant-error"] == category
    assert "synthetic-provider-secret" not in response.text


def test_saved_answer_can_be_narrated_after_ephemeral_handles_are_lost(tts_client, monkeypatch):
    client, calls = tts_client(firestore_enabled=True)
    storage = FakeFirestore()
    monkeypatch.setattr(firestore_async, "client", lambda **kwargs: storage)
    monkeypatch.setattr(firestore_async, "async_transactional", storage.transactional)
    with client:
        conversation = created(client)
        reply = send(client, "What does a Soil Health Card tell me?", conversation_id=conversation).json()
        assert reply.get("narration_id")
        # Simulate a backend restart before reopening the saved conversation.
        client.app.state.assistant_speech._narrations.clear()
        page = client.get(f"{BASE}/{conversation}", headers=AUTH).json()
        turn = page["turns"][0]
        assert "narration_id" not in turn["answer"]
        response = client.post(PATH, headers=AUTH, json={
            "conversation_id": conversation, "turn_id": turn["id"], "privacy_acknowledged": True,
        })
        assert response.status_code == 200 and response.json() == {"audio_base64": wav_data()}
        assert client.post(PATH, headers={"Authorization": "Bearer second.knowledge.fixture"}, json={
            "conversation_id": conversation, "turn_id": turn["id"], "privacy_acknowledged": True,
        }).status_code == 404
        assert client.post(PATH, headers=AUTH, json={
            "conversation_id": str(uuid4()), "turn_id": turn["id"], "privacy_acknowledged": True,
        }).status_code == 404
    payload = calls[-1]
    serialized = json.dumps(payload)
    assert reply["claims"][0]["text"] in serialized
    assert "Soil Health Card tell me" not in serialized
    assert "test-owner-private-sentinel" not in serialized


@pytest.mark.parametrize(("language", "expected"), [
    ("en", "Ask a local specialist to confirm the cause before treating the crop."),
    ("hi", "फसल के उपचार से पहले स्थानीय विशेषज्ञ से कारण की पुष्टि कराएँ।"),
    ("hinglish", "Ilaaj se pehle apne ilaake ke krishi visheshagya se rog ka kaaran pata karayein."),
])
def test_response_and_claim_safety_warnings_are_narrated_once_in_answer_language(tts_client, language, expected):
    client, _ = tts_client()
    with client:
        answer = ChatAnswer.model_validate(send(client).json())
    claim = answer.claims[0].model_copy(update={"safety": ("disease_treatment",)})
    answer = answer.model_copy(update={
        "language": language,
        "claims": (claim,),
        "safety": ("disease_treatment",),
    })

    text = speech._answer_text(answer)

    assert expected in text
    assert text.count(expected) == 1
    assert claim.text in text
    locale = "hi" if language == "hi" else "en"
    resource = json.loads((Path(__file__).resolve().parents[2] / f"frontend/src/i18n/locales/assistant.{locale}.json").read_text())
    if language != "hinglish":
        assert expected == resource["disease_treatment"]


@pytest.mark.parametrize("status", ["available", "stale"])
def test_modeled_weather_caution_is_narrated_only_for_available_or_stale_weather(tts_client, status):
    client, _ = tts_client()
    with client:
        answer = ChatAnswer.model_validate(send(client).json())
    weather = ModuleEvidence(
        evidence_id=f"module-{'a' * 32}", operation="weather.forecast", status=status,
        title="Weather forecast", summary="Forecast summary", retrieved_at=datetime.now(timezone.utc),
    )
    caution = speech._MODELED_WEATHER_CAUTION["en"]

    narrated = speech._answer_text(answer.model_copy(update={"tool_results": (weather,)}))
    unavailable = speech._answer_text(answer.model_copy(update={
        "tool_results": (weather.model_copy(update={"status": "unavailable"}),),
    }))

    assert caution in narrated
    assert caution not in unavailable


@pytest.mark.parametrize(("language", "locale"), [("en", "en"), ("hi", "hi"), ("hinglish", "en")])
def test_narration_warning_copy_matches_visible_localization(tts_client, language, locale):
    client, _ = tts_client()
    with client:
        answer = ChatAnswer.model_validate(send(client).json())
    resource = json.loads((Path(__file__).resolve().parents[2] / f"frontend/src/i18n/locales/assistant.{locale}.json").read_text())
    warning = "disease_treatment"
    caution = "modeled_weather"
    localized = speech._MODELED_WEATHER_CAUTION[locale]
    if language == "hinglish":
        localized_warning = "Ilaaj se pehle apne ilaake ke krishi visheshagya se rog ka kaaran pata karayein."
    else:
        localized_warning = resource[warning]
    weather = ModuleEvidence(
        evidence_id=f"module-{'b' * 32}", operation="weather.forecast", status="available",
        title="Weather forecast", retrieved_at=datetime.now(timezone.utc),
    )
    answer = answer.model_copy(update={
        "language": language, "safety": (warning,), "tool_results": (weather,),
    })

    text = speech._answer_text(answer)

    assert localized_warning in text
    assert localized in text
    assert localized == resource[caution]


def test_all_translated_warning_copy_matches_visible_locales():
    root = Path(__file__).resolve().parents[2] / "frontend/src/i18n/locales"
    for language, locale in (("en", "assistant.en.json"), ("hi", "assistant.hi.json")):
        resource = json.loads((root / locale).read_text())
        assert speech._SAFETY_WARNINGS[language] == {
            hazard: resource[hazard] for hazard in speech._SAFETY_WARNINGS[language]
        }
        assert speech._MODELED_WEATHER_CAUTION[language] == resource["modeled_weather"]


def test_narration_does_not_add_unrelated_warnings_and_preserves_ordinary_answers(tts_client):
    client, _ = tts_client()
    with client:
        answer = ChatAnswer.model_validate(send(client).json())
    expected = "\n".join(dict.fromkeys([*(part for claim in answer.claims for part in (claim.text, *claim.limitations)), *([answer.message] if answer.message else [])]))

    text = speech._answer_text(answer)

    assert text == expected
    assert not any(copy in text for copy in speech._SAFETY_WARNINGS["en"].values())
    assert speech._MODELED_WEATHER_CAUTION["en"] not in text


def test_duplicate_claim_and_response_warnings_are_not_repeated(tts_client):
    client, _ = tts_client()
    with client:
        answer = ChatAnswer.model_validate(send(client).json())
    warning = "financial_decisions"
    claim = answer.claims[0].model_copy(update={"safety": (warning,)})
    answer = answer.model_copy(update={"claims": (claim,), "safety": (warning,)})
    copy = speech._SAFETY_WARNINGS["en"][warning]

    assert speech._answer_text(answer).count(copy) == 1


def test_fertilizer_only_safety_response_does_not_repeat_its_existing_message_warning(tts_client):
    client, _ = tts_client()
    with client:
        answer = ChatAnswer.model_validate(send(client).json())
    warning = "fertilizer_dosage"
    answer = answer.model_copy(update={
        "status": "safety", "safety": (warning,), "claims": (), "tool_results": (), "message": "Use caution.",
    })

    text = speech._answer_text(answer)

    assert speech._SAFETY_WARNINGS["en"][warning] not in text
    assert "Use caution." in text

def test_invalid_audio_category_survives_the_http_error_handler(tts_client):
    client, calls = tts_client(lambda request: httpx.Response(200, json={"steps": []}))
    with client:
        handle = send(client).json()["narration_id"]
        response = client.post(PATH, headers={**AUTH, "Origin": ORIGIN},
                               json={"narration_id": handle, "privacy_acknowledged": True})
    assert response.status_code == 502
    assert response.headers["x-assistant-error"] == "provider-response"
    assert "x-assistant-error" in response.headers["access-control-expose-headers"].lower()
    assert len(calls) == 1


def test_provider_unavailable_cooldown_preserves_retry_after_without_extra_calls(tts_client):
    client, calls = tts_client(lambda request: httpx.Response(503, headers={"Retry-After": "20"}))
    with client:
        body = {"narration_id": send(client).json()["narration_id"], "privacy_acknowledged": True}
        for _ in range(3):
            response = client.post(PATH, headers=AUTH, json=body)
            assert response.status_code == 503
            assert response.headers["x-assistant-error"] == "provider-unavailable"
            assert 1 <= int(response.headers["retry-after"]) <= 20
        assert len(client.app.state.assistant_speech._gate.provider_calls) == 1
    assert len(calls) == 1


@pytest.mark.parametrize(("language", "date_text", "unit_warning"), [
    ("en", "19 December 2026", "The price unit is unverified"),
    ("hi", "19 दिसंबर 2026", "भाव की इकाई सत्यापित नहीं है"),
])
def test_narration_retains_dates_units_limitations_and_missing_inputs(language, date_text, unit_warning):
    market = ModuleEvidence(
        evidence_id="module-" + "c" * 32, operation="market.latest_prices", status="available",
        title="Reported market fixture", observed_at=date(2026, 12, 19),
        retrieved_at=datetime(2026, 12, 19, tzinfo=timezone.utc), timezone="Asia/Kolkata",
        facts=(ModuleFact(label="Reported modal price", value="1200"),
               ModuleFact(label="Reported minimum", value="1100", unit="INR")),
        limitations=("Fixture reporting scope",),
    )
    weather = ModuleEvidence(
        evidence_id="module-" + "d" * 32, operation="weather.field_operation", status="available",
        title="Irrigation fixture", retrieved_at=datetime(2026, 12, 19, tzinfo=timezone.utc),
        timezone="Asia/Kolkata",
        facts=(ModuleFact(label="Activity", value="irrigation"),
               ModuleFact(label="Window starts", value="2026-12-19T02:00:00Z"),
               ModuleFact(label="Rainfall", value="15", unit="mm")),
    )
    answer = ChatAnswer(status="module_answer", language=language, tool_results=(market, weather),
                        missing_inputs=("soil_test",))
    narrated = speech._answer_text(answer)
    assert date_text in narrated and "07:30 IST" in narrated and "2026-12-19T" not in narrated
    assert unit_warning in narrated and "1200" in narrated and "1100 INR" in narrated and "15 mm" in narrated
    assert "Fixture reporting scope" in narrated and speech._MODELED_WEATHER_CAUTION[language] in narrated
    assert speech._INPUT_LABELS[language]["soil_test"] in narrated
    assert ("root-zone moisture" if language == "en" else "जड़ों के पास की नमी") in narrated


def test_overlength_answer_gets_explicit_bounded_error_without_provider_call(tts_client, monkeypatch):
    client, calls = tts_client()
    monkeypatch.setattr(speech, "_MAX_TEXT_CHARS", 10)
    with client:
        answer = send(client).json()
        assert answer["narration_id"]
        response = client.post(PATH, headers=AUTH, json={"narration_id": answer["narration_id"], "privacy_acknowledged": True})
    assert response.status_code == 422
    assert response.headers["x-assistant-error"] == "speech-content-limit"
    assert not calls


def test_provider_timeout_header_is_exposed_without_provider_details(tts_client):
    def timeout(request):
        raise httpx.ReadTimeout("synthetic timeout detail", request=request)

    client, calls = tts_client(timeout)
    with client:
        handle = send(client).json()["narration_id"]
        response = client.post(PATH, headers={**AUTH, "Origin": ORIGIN},
                               json={"narration_id": handle, "privacy_acknowledged": True})
    assert response.status_code == 504
    assert response.headers["x-assistant-error"] == "provider-timeout"
    assert "synthetic timeout detail" not in response.text
    assert len(calls) == 1
