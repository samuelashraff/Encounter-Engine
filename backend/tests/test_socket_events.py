"""End-to-end tests: real Socket.IO clients against the app, backed by the test database."""
import asyncio
import re

from store import DEFAULT_BOARD_COLS as COLS, DEFAULT_BOARD_ROWS as ROWS
from tests.helpers import GOBLIN, UUID_PATTERN, error, session_id_for


async def test_create_and_join_share_session_state(new_player):
    dm = await new_player(account=True)
    code = await dm.create("Goblin ambush")

    player = await new_player()
    state = await player.join(code)

    # Clients know a session by its code; its id stays on the server.
    assert state["session"] == {"code": code, "title": "Goblin ambush", "cols": COLS, "rows": ROWS}
    assert state["tokens"] == []
    assert state["num_players"] == 2
    assert (await dm.wait_for("players_changed"))["num_players"] == 2


async def test_joining_your_own_session_again_is_harmless(new_player):
    dm = await new_player(account=True)
    code = await dm.create()
    # The session page re-joins after create; that must not double-count the player.
    assert (await dm.join(code))["num_players"] == 1


async def test_joining_unknown_or_malformed_sessions_fails(new_player):
    player = await new_player()
    assert await player.call("join_session", {"code": "00000000"}) == error("session_not_found")
    malformed = await player.call("join_session", {"code": "../../etc"})
    assert malformed["ok"] is False
    assert malformed["error"]["code"] == "invalid_request"
    assert "code" in malformed["error"]["detail"]  # says which field, for developers


async def test_sockets_outside_a_session_cannot_change_it(new_player):
    """#17: the session comes from the server's record of who joined, not the message."""
    dm = await new_player(account=True)
    code = await dm.create_as_dm()
    token = await dm.add_goblin(0.5, 0.5)

    outsider = await new_player()
    for event, payload in [
        ("add_token", {"monster_index": "goblin", "x": 0.1, "y": 0.1}),
        ("move_token", {"token_id": token["id"], "x": 0.1, "y": 0.1}),
        ("remove_token", {"token_id": token["id"]}),
    ]:
        assert await outsider.call(event, payload) == error("not_in_session")

    # Naming the session in the message (the old protocol) doesn't work either.
    old_style = await outsider.call("add_token", {
        "session_id": code, "monster_index": "goblin", "x": 0.1, "y": 0.1})
    assert old_style["ok"] is False

    state = await (await new_player()).join(code)
    assert [(t["id"], t["x"], t["y"]) for t in state["tokens"]] == [(token["id"], 0.5, 0.5)]
    assert dm.received("token_moved") == [] and dm.received("token_removed") == []


async def test_invalid_token_requests_are_rejected(new_player):
    dm = await new_player(account=True)
    await dm.create_as_dm()

    for payload in [
        {"monster_index": "goblin", "x": -1, "y": 3},                 # negative position
        {"monster_index": "goblin", "x": float("nan"), "y": 0.5},     # not a real number
        {"monster_index": "goblin"},                                  # missing position
        {"monster_index": "not-a-monster", "x": 0.5, "y": 0.5},       # unknown monster
        {"monster_index": "goblin", "x": 0.5, "y": 0.5,               # client-supplied data
         "monster": {"name": "Anything", "image": ".evil.example/x.png"}},
    ]:
        ack = await dm.call("add_token", payload)
        assert ack["ok"] is False, payload

    assert dm.received("token_added") == []


async def test_token_lifecycle_uses_server_side_monster_data(new_player):
    dm = await new_player(account=True)
    code = await dm.create_as_dm()
    player = await new_player()
    await player.join(code)

    token = await dm.add_goblin(0.25, 0.75)
    assert re.fullmatch(UUID_PATTERN, token["id"])
    assert token == {"id": token["id"], "kind": "monster", "monster": GOBLIN, "number": 1,
                     "x": 0.25, "y": 0.75, "zone": "board", "hp": {"current": 7, "max": 7}}
    # Players only learn whether a monster is down, not its HP (see test_hp.py).
    goblin_without_hp = {k: v for k, v in GOBLIN.items() if k != "hp"}
    assert await player.wait_for("token_added") == {**token, "monster": goblin_without_hp,
                                                    "hp": {"down": False}}

    assert (await dm.call("move_token", {"token_id": token["id"], "x": 0.5, "y": 0.6}))["ok"]
    assert await player.wait_for("token_moved") == {
        "token_id": token["id"], "x": 0.5, "y": 0.6, "zone": "board"}

    assert (await dm.call("remove_token", {"token_id": token["id"]}))["ok"]
    assert await player.wait_for("token_removed") == {"token_id": token["id"]}

    # Moving a removed token fails and doesn't bring it back.
    assert await dm.call("move_token", {"token_id": token["id"], "x": 0.1, "y": 0.1}) == error("token_not_found")
    assert (await (await new_player()).join(code))["tokens"] == []


async def test_removing_an_already_removed_token_is_harmless(new_player):
    dm = await new_player(account=True)
    code = await dm.create_as_dm()
    other_tab = await new_player(dm.player_id)  # the DM again, in a second tab
    await other_tab.join(code)
    token = await dm.add_goblin()

    acks = await asyncio.gather(
        dm.call("remove_token", {"token_id": token["id"]}),
        other_tab.call("remove_token", {"token_id": token["id"]}),
    )
    assert all(ack["ok"] for ack in acks)
    await asyncio.sleep(0.1)
    assert len(dm.received("token_removed")) == 1


async def test_simultaneous_moves_are_all_saved(new_player, store):
    """#19: two moves of different tokens at once must not overwrite each other."""
    dm = await new_player(account=True)
    code = await dm.create_as_dm()
    other_tab = await new_player(dm.player_id)  # only the DM moves monsters: a second DM tab
    await other_tab.join(code)
    # On separate rows, so they never collide.
    first, second = await dm.add_goblin(0.5, 0.5), await dm.add_goblin(0.5, 3.5)

    for step in range(1, 21):
        x = 0.5 + step * 0.5
        acks = await asyncio.gather(
            dm.call("move_token", {"token_id": first["id"], "x": x, "y": 0.5}),
            other_tab.call("move_token", {"token_id": second["id"], "x": x, "y": 3.5}),
        )
        assert all(ack["ok"] for ack in acks)
        saved = {t["id"]: (t["x"], t["y"]) for t in await store.list_tokens(await session_id_for(store, code))}
        assert saved == {first["id"]: (x, 0.5), second["id"]: (x, 3.5)}


async def test_leaving_updates_the_count_and_revokes_access(new_player):
    dm = await new_player(account=True)
    code = await dm.create()
    player = await new_player()
    await player.join(code)

    assert await player.call("leave_session") == {"ok": True}
    assert (await dm.wait_for("players_changed", count=2))["num_players"] == 1
    assert await player.call("add_token", {"monster_index": "goblin", "x": 0.5, "y": 0.5}) == error("not_in_session")


async def test_disconnecting_counts_as_leaving(new_player):
    dm = await new_player(account=True)
    code = await dm.create()
    player = await new_player()
    await player.join(code)

    await player.sio.disconnect()
    assert (await dm.wait_for("players_changed", count=2))["num_players"] == 1


async def test_positions_must_be_on_the_sessions_board(new_player):
    """Positions are grid squares; a new session gets the default board size, edges included."""
    dm = await new_player(account=True)
    await dm.create_as_dm()

    corner = await dm.add_goblin(COLS, ROWS)
    assert (corner["x"], corner["y"]) == (COLS, ROWS)

    off_board = error("off_board")
    assert await dm.call("add_token", {"monster_index": "goblin", "x": COLS + 0.5, "y": 1}) == off_board
    assert await dm.call("move_token", {"token_id": corner["id"], "x": 1, "y": ROWS + 0.5}) == off_board
