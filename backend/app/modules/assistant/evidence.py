"""Construct small, attributable evidence projections from typed service results."""

from datetime import datetime, timezone
from uuid import uuid4

from pydantic import ValidationError

from .module_contracts import EvidenceSource, ModuleEvidence, ModuleFact


def localized(language: str, english: str, hindi: str, hinglish: str | None = None) -> str:
    return hindi if language == "hi" else (hinglish or english) if language == "hinglish" else english


def fact(label: str, value=None, unit: str | None = None) -> ModuleFact:
    if value is None:
        rendered = None
    elif hasattr(value, "isoformat"):
        rendered = value.isoformat()
    else:
        rendered = str(value)
    return ModuleFact(label=label[:200], value=rendered[:700] if rendered else None, unit=unit)


def sources(pairs) -> tuple[EvidenceSource, ...]:
    result = []
    seen = set()
    for name, url in pairs:
        if (name, url) in seen:
            continue
        seen.add((name, url))
        try:
            result.append(EvidenceSource(name=name, url=url))
        except ValidationError:
            continue
        if len(result) == 5:
            break
    return tuple(result)


def evidence(operation, status, title, *, facts=(), limitations=(), **metadata) -> ModuleEvidence:
    return ModuleEvidence(
        evidence_id="module-" + uuid4().hex, operation=operation, status=status, title=title,
        facts=tuple(facts)[:24], limitations=tuple(dict.fromkeys(limitations))[:6],
        **{"retrieved_at": datetime.now(timezone.utc), **metadata},
    )
