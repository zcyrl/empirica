"""Runtime configuration for the prototype.

All model settings come from `.env` (or the process environment). The API key
is never printed, stored in code, or sent anywhere except the configured model
endpoint.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv
from openai import OpenAI

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
PROMPTS_DIR = BASE_DIR / "prompts"
ENV_PATH = BASE_DIR / ".env"


class ConfigError(RuntimeError):
    """A required setting is missing or invalid."""


@dataclass(frozen=True)
class Settings:
    api_key: str = field(repr=False)
    base_url: str
    model_name: str
    max_output_tokens: int
    max_context_chunks: int
    daily_message_cap: int
    min_retrieval_score: float = 0.1
    fallback_enabled: bool = False
    max_context_tokens: int = 1_000_000

    def client(self) -> OpenAI:
        # The OpenCode Go endpoint expects a stable session header and a client
        # user agent. This is routing metadata, not a secret.
        return OpenAI(
            api_key=self.api_key,
            base_url=self.base_url,
            timeout=300.0,
            default_headers={
                "x-opencode-session": "empo-ai-pdf-prototype",
                "User-Agent": "empo-ai-pdf-prototype/0.1",
            },
        )


def _text(name: str, default: str | None = None) -> str:
    value = (os.getenv(name) or "").strip() or (default or "")
    if not value:
        raise ConfigError(
            f"{name} is missing. Copy .env.example to .env and fill it in."
        )
    return value


def _int(name: str, default: int, minimum: int, maximum: int) -> int:
    # MAX_OUTPUT_TOKENS includes hidden reasoning tokens on reasoning models.
    # 1000 leaves room for a short answer after the model thinks.
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError as exc:
        raise ConfigError(f"{name} must be an integer, got {raw!r}") from exc
    if not minimum <= value <= maximum:
        raise ConfigError(f"{name} must be between {minimum} and {maximum}, got {value}")
    return value


def _float(name: str, default: float) -> float:
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError as exc:
        raise ConfigError(f"{name} must be a number, got {raw!r}") from exc


def _bool(name: str, default: bool) -> bool:
    raw = (os.getenv(name) or "").strip().lower()
    if not raw:
        return default
    return raw in {"1", "true", "yes", "on"}


def load_settings() -> Settings:
    """Load settings from .env / the environment. Never echo the key."""
    load_dotenv(ENV_PATH, override=False)
    return Settings(
        api_key=_text("API_KEY"),
        base_url=_text("BASE_URL"),
        model_name=_text("MODEL_NAME"),
        max_output_tokens=_int("MAX_OUTPUT_TOKENS", 16384, 64, 65536),
        max_context_chunks=_int("MAX_CONTEXT_CHUNKS", 400, 1, 4000),
        max_context_tokens=_int("MAX_CONTEXT_TOKENS", 1_000_000, 8_000, 1_000_000),
        daily_message_cap=_int("DAILY_MESSAGE_CAP", 50, 1, 10000),
        min_retrieval_score=_float("MIN_RETRIEVAL_SCORE", 0.1),
        fallback_enabled=_bool("FALLBACK_ENABLED", False),
    )


def redact(text: str, settings: Settings | None = None) -> str:
    """Remove the API key from any string before it is printed or saved."""
    key = settings.api_key if settings else (os.getenv("API_KEY") or "").strip()
    if key:
        text = text.replace(key, "[REDACTED]")
    return text
