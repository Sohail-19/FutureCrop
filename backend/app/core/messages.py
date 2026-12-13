from collections.abc import Mapping

from pydantic import BaseModel, Field, model_validator


class Message(BaseModel):
    key: str
    params: dict[str, str | int | float] = Field(default_factory=dict)


class LocalizedText(str):
    def __new__(cls, value: str, messages: tuple[Message, ...]):
        text = super().__new__(cls, value)
        text.messages = messages
        return text


def message(key: str, english: str, **params: str | int | float) -> LocalizedText:
    return LocalizedText(english.format_map(params) if params else english, (Message(key=key, params=params),))


def join_messages(*parts: str) -> LocalizedText:
    visible = tuple(part for part in parts if part)
    return LocalizedText(" ".join(visible), tuple(
        item for part in visible if isinstance(part, LocalizedText) for item in part.messages
    ))


class TranslatedResponse(BaseModel):
    translations: dict[str, tuple[Message, ...]] = Field(default_factory=dict)

    @model_validator(mode="before")
    @classmethod
    def collect_messages(cls, data):
        if not isinstance(data, Mapping):
            return data
        keys = dict(data.get("translations") or {})
        for name, value in data.items():
            if isinstance(value, LocalizedText):
                keys[name] = value.messages
            elif isinstance(value, (tuple, list)):
                for index, item in enumerate(value):
                    if isinstance(item, LocalizedText):
                        keys[f"{name}.{index}"] = item.messages
        return {**data, "translations": keys}
