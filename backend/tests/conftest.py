import os
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import load_settings
from app.factory import create_app


@pytest.fixture(autouse=True)
def isolated_futurecrop_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in tuple(os.environ):
        if key.upper().startswith("FUTURECROP_"):
            monkeypatch.delenv(key)


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app(load_settings(env_file=None))) as test_client:
        yield test_client
