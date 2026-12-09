import os
import socket
from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import load_settings
from app.factory import create_app


@pytest.fixture(autouse=True)
def isolated_futurecrop_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in tuple(os.environ):
        if key.upper().startswith("FUTURECROP_"):
            monkeypatch.delenv(key)


@pytest.fixture
def application() -> FastAPI:
    return create_app(load_settings(env_file=None))


@pytest.fixture(autouse=True)
def deny_network(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    attempted = False

    def reject(*_args: object, **_kwargs: object) -> None:
        nonlocal attempted
        attempted = True
        raise AssertionError("Backend tests must use an in-process transport.")

    for method in ("connect", "connect_ex", "sendto"):
        monkeypatch.setattr(socket.socket, method, reject)
    for method in ("getaddrinfo", "gethostbyname", "gethostbyname_ex", "create_connection"):
        monkeypatch.setattr(socket, method, reject)
    yield
    assert not attempted, "A backend test attempted network I/O."


@pytest.fixture
def client(application: FastAPI) -> Iterator[TestClient]:
    with TestClient(application) as test_client:
        yield test_client
