"""Tokens can't share squares: placing or moving onto an occupied square is rejected."""
import asyncio

import pytest

from board import overlaps
from models.monsters import Monster
from monsters import footprint_squares
from store import Board
from tests.helpers import error, session_id_for

TAKEN = error("space_taken")


@pytest.mark.parametrize("a, b, expected", [
    ((2.5, 2.5, 1), (2.5, 2.5, 1), True),    # same square
    ((2.5, 2.5, 1), (3.5, 2.5, 1), False),   # side by side
    ((2.5, 2.5, 1), (3.5, 3.5, 1), False),   # touching corners
    ((4.0, 4.0, 2), (4.5, 4.5, 1), True),    # inside a Large token's 2x2
    ((4.0, 4.0, 2), (5.5, 4.5, 1), False),   # just right of it
    ((4.0, 4.0, 2), (2.5, 2.5, 1), False),   # diagonal, corners touching
    ((10.0, 10.0, 4), (11.5, 8.5, 3), True), # Gargantuan vs Huge, partly overlapping
])
def test_overlaps(a, b, expected):
    assert overlaps(a, b) is expected
    assert overlaps(b, a) is expected


def test_tokens_from_before_sizes_take_one_square():
    assert footprint_squares(Monster.model_validate({"index": "goblin", "name": "Goblin"})) == 1  # no size stored
    assert footprint_squares(Monster(index="aboleth", name="Aboleth", size="large")) == 2


async def test_cannot_place_on_an_occupied_square(new_player):
    dm = await new_player(account=True)
    await dm.create_as_dm()
    await dm.add_goblin(2.5, 2.5)

    assert await dm.call("add_token", {"monster_index": "goblin", "x": 2.5, "y": 2.5}) == TAKEN
    await dm.add_goblin(3.5, 2.5)  # the square next to it is fine
    assert len(dm.received("token_added")) == 2


async def test_large_creatures_block_all_their_squares(new_player):
    dm = await new_player(account=True)
    await dm.create_as_dm()
    # The Aboleth is Large: centred on a grid intersection, it covers the 2x2 squares around it.
    ack = await dm.call("add_token", {"monster_index": "aboleth", "x": 4, "y": 4})
    assert ack["ok"], ack

    for x, y in [(3.5, 3.5), (4.5, 3.5), (3.5, 4.5), (4.5, 4.5)]:
        assert await dm.call("add_token", {"monster_index": "goblin", "x": x, "y": y}) == TAKEN
    await dm.add_goblin(5.5, 4.5)  # beside it
    await dm.add_goblin(2.5, 2.5)  # diagonally, corners touching


async def test_cannot_move_onto_another_token(new_player, store):
    dm = await new_player(account=True)
    code = await dm.create_as_dm()
    first = await dm.add_goblin(1.5, 1.5)
    second = await dm.add_goblin(5.5, 5.5)

    assert await dm.call("move_token", {"token_id": second["id"], "x": 1.5, "y": 1.5}) == TAKEN
    saved = {t.id: (t.x, t.y) for t in await store.list_tokens(await session_id_for(store, code))}
    assert saved[second["id"]] == (5.5, 5.5)
    assert dm.received("token_moved") == []

    # A token never blocks itself, so dropping it back where it was works.
    assert (await dm.call("move_token", {"token_id": first["id"], "x": 1.5, "y": 1.5}))["ok"]


async def test_simultaneous_drops_on_the_same_square_only_place_one(new_player, monkeypatch):
    # Slow down the "is it free?" read, so every drop checks before any of them writes: only
    # the session's lock (store.board) then stops them all from succeeding.
    original_list_tokens = Board.list_tokens

    async def slow_list_tokens(self):
        tokens = await original_list_tokens(self)
        await asyncio.sleep(0.05)
        return tokens

    monkeypatch.setattr(Board, "list_tokens", slow_list_tokens)

    dm = await new_player(account=True)
    code = await dm.create_as_dm()
    # Only the DM places monsters, so the simultaneous drops come from four of the DM's tabs.
    tabs = [dm]
    for _ in range(3):
        tab = await new_player(dm.player_id)
        await tab.join(code)
        tabs.append(tab)

    acks = await asyncio.gather(*[
        tab.call("add_token", {"monster_index": "goblin", "x": 7.5, "y": 7.5}) for tab in tabs
    ])
    assert sum(ack["ok"] for ack in acks) == 1
    assert [ack for ack in acks if not ack["ok"]] == [TAKEN] * 3
