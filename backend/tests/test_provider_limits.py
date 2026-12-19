import logging

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.core.config import Settings
from app.core.provider_limits import ProviderLimits


@pytest.mark.parametrize("field", ["weather_requests_per_minute", "weather_requests_per_day", "market_requests_per_minute", "market_requests_per_day"])
@pytest.mark.parametrize("value", [0, -1, 10_001])
def test_provider_budget_settings_reject_unsafe_bounds(field, value):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, **{field: value})


def test_concurrency_failures_distinct_and_diagnostic_messages_bounded(caplog):
    limits = ProviderLimits("weather", 1, 2)
    with caplog.at_level(logging.WARNING, logger="futurecrop.provider"):
        for _ in range(3):
            with pytest.raises(HTTPException) as exc:
                limits.check_capacity(100, 12, 12)
            assert exc.value.status_code == 503
            assert exc.value.headers == {"X-Provider-Error": "concurrency-limit", "Retry-After": "2"}
        limits.reserve(100)
        for _ in range(3):
            with pytest.raises(HTTPException) as exc:
                limits.reserve(101)
            assert exc.value.headers["X-Provider-Error"] == "application-rate-limit"
        assert caplog.text.count("event=concurrency_limit") == 1
        assert caplog.text.count("event=application_budget") == 1
        assert "provider=weather" in caplog.text
