import json
import re
from ipaddress import IPv6Address, ip_address
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, ValidationError, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict, SettingsError

from .provider_limits import (
    MARKET_REQUESTS_PER_DAY, MARKET_REQUESTS_PER_MINUTE, WEATHER_REQUESTS_PER_DAY, WEATHER_REQUESTS_PER_MINUTE,
)

BACKEND_ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
LOCAL_CORS_ORIGINS = ("http://localhost:5173", "http://127.0.0.1:5173")
_AUTHORITY = re.compile(r"(?:\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::[0-9]{1,5})?", re.IGNORECASE)
_DNS_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
_IPV4_NUMBER = re.compile(r"(?:[0-9]+|0x[0-9a-f]*)")


def _normalize_origin(origin: str) -> str:
    invalid = "Use an HTTP(S) origin without a wildcard, path, query, fragment, or credentials."

    if any(character.isspace() or ord(character) < 32 or ord(character) == 127 for character in origin):
        raise ValueError(invalid)
    if any(delimiter in origin for delimiter in ("?", "#")):
        raise ValueError(invalid)

    try:
        url = urlsplit(origin)
        port = url.port
    except ValueError:
        raise ValueError(invalid) from None

    host = url.hostname
    if (
        url.scheme not in {"http", "https"}
        or not host
        or not _AUTHORITY.fullmatch(url.netloc)
        or url.path
        or port == 0
    ):
        raise ValueError(invalid)

    dns_name = host.removesuffix(".")
    try:
        address = ip_address(dns_name)
    except ValueError:
        labels = dns_name.split(".")
        if (
            len(dns_name) > 253
            or not all(_DNS_LABEL.fullmatch(label) for label in labels)
            or _IPV4_NUMBER.fullmatch(labels[-1])
        ):
            raise ValueError(invalid) from None
        authority = host
    else:
        authority = f"[{address.compressed}]" if isinstance(address, IPv6Address) else str(address)

    default_port = 443 if url.scheme == "https" else 80
    port_suffix = f":{port}" if port is not None and port != default_port else ""
    return f"{url.scheme}://{authority}{port_suffix}"


def _is_local_host(host: str) -> bool:
    host = host.removesuffix(".")
    if host == "localhost" or host.endswith(".localhost"):
        return True
    try:
        address = ip_address(host)
    except ValueError:
        return False
    if isinstance(address, IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped
    return address.is_loopback or address.is_unspecified


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="FUTURECROP_",
        env_file=BACKEND_ENV_FILE,
        env_file_encoding="utf-8",
        enable_decoding=False,
        extra="ignore",
        frozen=True,
        hide_input_in_errors=True,
    )

    environment: Literal["development", "test", "production"] = "development"
    debug: bool = False
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    cors_origins: tuple[str, ...] = LOCAL_CORS_ORIGINS
    weather_cache_ttl_seconds: int = Field(default=600, ge=1, le=3600)
    weather_requests_per_minute: int = Field(default=WEATHER_REQUESTS_PER_MINUTE, ge=1, le=600)
    weather_requests_per_day: int = Field(default=WEATHER_REQUESTS_PER_DAY, ge=1, le=10_000)
    ogd_api_key: SecretStr = SecretStr("")
    market_cache_ttl_seconds: int = Field(default=300, ge=1, le=3600)
    market_requests_per_minute: int = Field(default=MARKET_REQUESTS_PER_MINUTE, ge=1, le=600)
    market_requests_per_day: int = Field(default=MARKET_REQUESTS_PER_DAY, ge=1, le=10_000)
    market_snapshot_path: Path | None = None
    market_snapshot_sha256: str | None = None
    market_forecast_registry_path: Path | None = None
    market_forecast_registry_sha256: str | None = None
    firebase_project_id: str | None = None
    firebase_admin_credentials_file: SecretStr = SecretStr("")
    firestore_enabled: bool = False
    knowledge_index_path: Path | None = None
    knowledge_index_sha256: str | None = None
    knowledge_manifest_sha256: str | None = None
    assistant_enabled: bool = False
    gemini_api_key: SecretStr = SecretStr("")
    gemini_model: str = ""
    gemini_tts_model: str = ""
    assistant_timeout_seconds: int | None = 20
    assistant_max_input_chars: int | None = 512
    assistant_max_output_tokens: int | None = 900
    assistant_concurrency: int | None = 2
    assistant_user_requests_per_minute: int | None = 4
    assistant_global_requests_per_minute: int | None = 8
    assistant_global_requests_per_day: int | None = 60

    @field_validator("assistant_enabled", mode="before")
    @classmethod
    def explicit_assistant_enablement(cls, value: object) -> bool:
        return value is True or (isinstance(value, str) and value.strip().casefold() == "true")

    @field_validator(
        "assistant_timeout_seconds", "assistant_max_input_chars", "assistant_max_output_tokens",
        "assistant_concurrency", "assistant_user_requests_per_minute", "assistant_global_requests_per_minute",
        "assistant_global_requests_per_day", mode="before",
    )
    @classmethod
    def assistant_optional_limits(cls, value: object) -> int | None:
        # A malformed optional provider setting disables chat without preventing application startup.
        if type(value) is int:
            return value
        if isinstance(value, str) and re.fullmatch(r"[0-9]{1,5}", value.strip()):
            return int(value)
        return None

    @field_validator("market_snapshot_path", "market_snapshot_sha256", "market_forecast_registry_path",
                     "market_forecast_registry_sha256", mode="before")
    @classmethod
    def blank_market_setting(cls, value: object) -> object:
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("knowledge_index_path", "knowledge_index_sha256", "knowledge_manifest_sha256", mode="before")
    @classmethod
    def blank_knowledge_setting(cls, value: object) -> object:
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("firebase_project_id", mode="before")
    @classmethod
    def validate_firebase_project(cls, value: object) -> str | None:
        # Optional authentication must not prevent public services from starting.
        return value if isinstance(value, str) and re.fullmatch(r"[a-z][a-z0-9-]{4,28}[a-z0-9]", value) else None

    @field_validator("cors_origins", mode="before")
    @classmethod
    def decode_origins(cls, value: object) -> object:
        # Decode the selected value after environment and dotenv precedence is resolved.
        if not isinstance(value, str):
            return value
        message = "Use a JSON array of origin strings."
        try:
            origins = json.loads(value)
        except json.JSONDecodeError:
            raise ValueError(message) from None
        if not isinstance(origins, list):
            raise ValueError(message)
        return origins

    @field_validator("cors_origins")
    @classmethod
    def validate_origins(cls, origins: tuple[str, ...]) -> tuple[str, ...]:
        return tuple(dict.fromkeys(_normalize_origin(origin) for origin in origins))

    @model_validator(mode="after")
    def validate_production(self) -> "Settings":
        if self.environment != "production":
            return self

        if self.debug:
            raise ValueError("Production requires FUTURECROP_DEBUG=false.")
        if "cors_origins" not in self.model_fields_set or not self.cors_origins:
            raise ValueError("Production requires explicit HTTPS origins in FUTURECROP_CORS_ORIGINS.")
        for origin in self.cors_origins:
            url = urlsplit(origin)
            if url.scheme != "https" or _is_local_host(url.hostname or ""):
                raise ValueError(
                    "Production FUTURECROP_CORS_ORIGINS must use HTTPS and exclude local addresses."
                )
        return self


class ConfigurationError(RuntimeError):
    """A startup configuration error safe to display to the operator."""


def load_settings(*, env_file: Path | None = BACKEND_ENV_FILE) -> Settings:
    try:
        return Settings(_env_file=env_file)
    except ValidationError as exc:
        details = []
        for issue in exc.errors(include_input=False, include_context=False, include_url=False):
            location = issue["loc"]
            message = issue["msg"].removeprefix("Value error, ")
            field = f"FUTURECROP_{location[0].upper()}. " if location else ""
            details.append(f"{field}{message}")
        raise ConfigurationError("Invalid FutureCrop configuration. " + " ".join(details)) from None
    except SettingsError:
        raise ConfigurationError("Unable to load the FutureCrop environment settings.") from None
    except (OSError, UnicodeError):
        raise ConfigurationError("Unable to read the FutureCrop backend environment file.") from None
