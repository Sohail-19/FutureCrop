"""Offline tests for opt-in, public-only speech and the Gemini Interactions contract."""

import asyncio
import base64
import io
import json
import wave
from uuid import uuid4

import httpx
import pytest
from firebase_admin import auth

from app.modules.assistant import speech
from app.modules.assistant.chat import ChatFailure
from app.modules.assistant.chat_contracts import ChatAnswer, ChatRequest
from test_assistant_chat import KEY, make_client, send  # noqa: F401
from test_assistant_knowledge import AUTH, ORIGIN, fixture_identity, released_index  # noqa: F401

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


def test_only_owner_can_request_public_audio_and_no_speech_runs_during_chat(tts_client):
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
        *(claim["text"] for claim in answer["claims"]), *([answer["message"]] if answer["message"] else []),
    ]))
    assert payload["response_format"] == {"type": "audio", "mime_type": "audio/wav"}
    for value in (question, handle, "test-owner-private-sentinel", "synthetic@example.test", "citation_ids"):
        assert value not in json.dumps(payload)


@pytest.mark.parametrize(("model", "eligibility"), [("", False), ("unreviewed", False), ("gemini-3.8-flash-lite-tts", True)])
def test_opt_in_and_exact_model_allowlist(tts_client, model, eligibility):
    client, calls = tts_client(gemini_tts_model=model)
    with client:
        answer = send(client).json()
        assert ("narration_id" in answer) is eligibility
    assert not calls


def test_private_farm_and_tool_requests_keep_device_fallback(tts_client):
    client, calls = tts_client()
    with client:
        farm = send(client, "What does a Soil Health Card tell me?", use_farm_context=True)
        assert farm.status_code == 200 and "narration_id" not in farm.json()
        tools = send(client, "What does a Soil Health Card tell me?", tools={})
        assert tools.status_code == 200 and "narration_id" not in tools.json()
        withheld = send(client, "My email is private-sentinel@example.test. Tell me about soil testing.")
        assert withheld.status_code == 200 and withheld.json()["status"] == "privacy"
        assert "narration_id" not in withheld.json()
    assert not calls


def test_provider_quota_and_cooldown_do_not_retry(tts_client):
    client, calls = tts_client(lambda request: httpx.Response(429, headers={"Retry-After": "18"}, text="provider-sentinel"))
    with client:
        handle = send(client).json()["narration_id"]
        body = {"narration_id": handle, "privacy_acknowledged": True}
        for _ in range(2):
            reply = client.post(PATH, headers=AUTH, json=body)
            assert reply.status_code == 429 and reply.headers["retry-after"] == "18"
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


def test_language_uses_fixed_style_and_preserves_numbers_units_and_warnings():
    sentence = "May reach 32 °C. Mitti dekh kar faisla lein. Do not exceed 15 mm."
    calls = []

    def transport(request):
        calls.append(json.loads(request.content))
        return httpx.Response(200, json=audio_reply())

    async def generate():
        provider = speech.GeminiSpeech(KEY, MODEL, httpx.MockTransport(transport))
        try:
            return await provider.generate(sentence, "hinglish")
        finally:
            await provider.close()

    audio = asyncio.run(generate())
    assert audio.audio_base64 == wav_data()
    part = calls[0]["input"][0]["content"][0]
    assert part["text"] == sentence
    assert "Roman Hindi" in part["annotations"][0]["style"]


def test_saved_grant_expires_and_is_never_written_into_the_answer(tts_client, monkeypatch):
    client, _ = tts_client()
    with client:
        answer = ChatAnswer.model_validate(send(client).json())
        assert answer.narration_id
        stored = answer.model_copy(update={"narration_id": None})
        assert "narration_id" not in stored.model_dump()
        service = client.app.state.assistant_speech
        body = ChatRequest(question="Soil testing", privacy_acknowledged=True, client_request_id=str(uuid4()),
                           conversation_id=str(uuid4()))
        assert not service.register("owner", body, stored).narration_id
        stored._grounded_here = True
        registered = service.register("owner", body, stored)
        assert registered.narration_id and registered.narration_id != answer.narration_id
        assert service.restore("owner", body.conversation_id, body.client_request_id, stored) == registered
        assert not service.restore("different-owner", body.conversation_id, body.client_request_id, stored).narration_id
        service.forget("owner", body.conversation_id)
        assert not service.restore("owner", body.conversation_id, body.client_request_id, stored).narration_id
        registered = service.register("owner", body, stored)
        expires = speech.monotonic() + 1801
        monkeypatch.setattr(speech, "monotonic", lambda: expires)
        assert not service.restore("owner", body.conversation_id, body.client_request_id, stored).narration_id
        reply = client.post(PATH, headers=AUTH, json={"narration_id": answer.narration_id, "privacy_acknowledged": True})
        assert reply.status_code == 404
