"""Process-local outbound attempt budgets and sanitized provider backpressure."""

import logging
from collections import deque
from math import ceil

from fastapi import HTTPException

WEATHER_REQUESTS_PER_MINUTE = 30
WEATHER_REQUESTS_PER_DAY = 600
MARKET_REQUESTS_PER_MINUTE = 20
MARKET_REQUESTS_PER_DAY = 300
PROVIDER_ERROR_HEADER = "X-Provider-Error"
PROVIDER_ERRORS = frozenset({
    (429, "application-rate-limit"), (429, "provider-rate-limit"),
    (503, "provider-overloaded"), (503, "concurrency-limit"),
})
_logger = logging.getLogger("futurecrop.provider")


class ProviderLimits:
    """Charge every outbound attempt, including retries, but never cache hits.

    Calls and state transitions are synchronous within one async service process.
    The rolling queues retain at most the configured daily number of attempts.
    """

    def __init__(self, name: str, per_minute: int, per_day: int):
        self._name = name
        self._per_minute = per_minute
        self._per_day = per_day
        self._minute: deque[float] = deque()
        self._day: deque[float] = deque()
        self.cooldown_until = 0.0
        self._cooldown_status = 429
        self._last_budget_notice = float('-inf')
        self._last_capacity_notice = float('-inf')

    def _failure(self, status: int, reason: str, delay: int) -> HTTPException:
        return HTTPException(status, headers={PROVIDER_ERROR_HEADER: reason, "Retry-After": str(max(1, delay))})

    @property
    def cooldown_status(self) -> int:
        return self._cooldown_status

    def check_cooldown(self, now: float) -> None:
        remaining = ceil(self.cooldown_until - now)
        if remaining > 0:
            reason = "provider-rate-limit" if self._cooldown_status == 429 else "provider-overloaded"
            raise self._failure(self._cooldown_status, reason, remaining)

    def provider_cooldown(self, now: float, status: int, delay: int) -> HTTPException:
        delay = max(1, min(86_400, delay))
        if now + delay > self.cooldown_until:
            self.cooldown_until = now + delay
            self._cooldown_status = status
            _logger.warning("provider=%s event=upstream_cooldown status=%d retry_seconds=%d", self._name, status, delay)
        reason = "provider-rate-limit" if status == 429 else "provider-overloaded"
        return self._failure(status, reason, ceil(self.cooldown_until - now))

    def check_capacity(self, now: float, active: int, capacity: int) -> None:
        if active >= capacity:
            if now - self._last_capacity_notice >= 30:
                _logger.warning("provider=%s event=concurrency_limit", self._name)
                self._last_capacity_notice = now
            raise self._failure(503, "concurrency-limit", 2)

    def reserve(self, now: float) -> None:
        self.check_cooldown(now)
        delays = []
        for queue, window, limit in ((self._minute, 60, self._per_minute), (self._day, 86_400, self._per_day)):
            while queue and queue[0] <= now - window:
                queue.popleft()
            if len(queue) >= limit:
                delays.append(ceil(queue[0] + window - now))
        if delays:
            delay = max(delays)
            if now - self._last_budget_notice >= 30:
                _logger.warning("provider=%s event=application_budget retry_seconds=%d", self._name, delay)
                self._last_budget_notice = now
            raise self._failure(429, "application-rate-limit", delay)
        self._minute.append(now)
        self._day.append(now)
