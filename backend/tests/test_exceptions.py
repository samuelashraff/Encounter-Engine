"""Error replies: every error has its own stable code, replies carry it (plus any detail for
developers), unexpected failures become "internal_error", and the frontend has wording for
every code."""
import pathlib
import re

import pytest

import exceptions
from exceptions import AppException, InvalidRequestException, SpaceTakenException
from store import Board
from tests.helpers import error


def error_classes() -> list[type[AppException]]:
    """Every error the server can report: the classes that define their own code."""
    return [cls for cls in vars(exceptions).values()
            if isinstance(cls, type) and issubclass(cls, AppException) and "code" in cls.__dict__]


def test_every_error_has_its_own_code():
    codes = [cls.code for cls in error_classes()]
    assert len(codes) == len(set(codes))
    assert all(cls.__name__.endswith("Exception") for cls in error_classes())


def test_replies_carry_the_code_and_any_detail():
    assert SpaceTakenException().to_reply() == error("space_taken")
    assert InvalidRequestException("name: too long").to_reply() == {
        "ok": False, "error": {"code": "invalid_request", "detail": "name: too long"}}


async def test_unexpected_failures_are_reported_as_internal_errors(new_player, monkeypatch):
    dm = await new_player(account=True)
    await dm.create_as_dm()

    async def broken(*args, **kwargs):
        raise RuntimeError("the database fell over")

    monkeypatch.setattr(Board, "list_tokens", broken)
    # The client learns something went wrong, but not the internals (those go to the log).
    assert await dm.call("add_token", {"monster_index": "goblin", "x": 1.5, "y": 1.5}) == error("internal_error")


FRONTEND_MESSAGES = pathlib.Path(__file__).resolve().parents[2] / "frontend" / "src" / "utils" / "errors.ts"


@pytest.mark.skipif(not FRONTEND_MESSAGES.exists(), reason="the frontend isn't checked out next to the backend")
def test_the_frontend_has_wording_for_every_error_code():
    text = FRONTEND_MESSAGES.read_text()
    table = text[text.index("ERROR_MESSAGES"):]
    table = table[:table.index("};")]
    worded = set(re.findall(r"^\s+(\w+):", table, flags=re.M))
    assert {cls.code for cls in error_classes()} - worded == set()
