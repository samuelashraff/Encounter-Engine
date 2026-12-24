"""Player tokens: created for each player, waiting in the starting area ("bench") above the
board until they're moved onto it. The DM gets none; monsters can't go in the starting area."""
import json

from board import BENCH_SLOTS, spot_for_new_player
from store import SessionStore

OFF_BOARD = {"ok": False, "error": "That position is off the board."}
TAKEN = {"ok": False, "error": "That space is already taken."}


async def join_as(new_player, session_id: str, role: str, name: str | None = None):
    someone = await new_player()
    await someone.join(session_id)
    ack = await someone.call("choose_role", {"role": role} if name is None else {"role": role, "name": name})
    assert ack["ok"], ack
    return someone, ack["you"]


def player_tokens(state_or_tokens) -> list[dict]:
    tokens = state_or_tokens["tokens"] if isinstance(state_or_tokens, dict) else state_or_tokens
    return [t for t in tokens if t["kind"] == "player"]


async def test_players_get_a_token_in_the_starting_area_and_the_dm_does_not(new_player):
    creator = await new_player()
    session_id = await creator.create()
    dm, _ = await join_as(new_player, session_id, "dm")
    thorin, thorin_member = await join_as(new_player, session_id, "player", "Thorin")
    _, elara_member = await join_as(new_player, session_id, "player", "Elara")

    tokens = player_tokens(await dm.join(session_id))
    assert [(t["name"], t["owner"], t["zone"], t["x"], t["y"]) for t in tokens] == [
        ("Thorin", thorin_member["id"], "bench", 0.5, 0.5),
        ("Elara", elara_member["id"], "bench", 1.5, 0.5),
    ]
    # Everyone was told as each token appeared.
    assert [t["name"] for t in dm.received("token_added")] == ["Thorin", "Elara"]
    # The owner is the public member id, never a player_id.
    assert thorin.player_id not in json.dumps(dm.events)


async def test_coming_back_reuses_your_token_and_replaces_a_removed_one(new_player):
    creator = await new_player()
    session_id = await creator.create_as_dm()
    thorin, _ = await join_as(new_player, session_id, "player", "Thorin")
    token = player_tokens(await thorin.join(session_id))[0]

    # Reloading the page (a new socket, same browser) doesn't make a second token.
    tab = await new_player(thorin.player_id)
    assert player_tokens(await tab.join(session_id)) == [token]

    # If the token is removed, the player gets a new one the next time they join.
    assert (await creator.call("remove_token", {"token_id": token["id"]}))["ok"]
    again = await new_player(thorin.player_id)
    replacement = player_tokens(await again.join(session_id))
    assert len(replacement) == 1 and replacement[0]["id"] != token["id"]
    assert replacement[0]["zone"] == "bench"


async def test_a_full_starting_area_sends_new_players_to_the_board_edge(new_player):
    creator = await new_player()
    session_id = await creator.create()
    for i in range(BENCH_SLOTS + 1):
        await join_as(new_player, session_id, "player", f"Hero {i}")

    tokens = player_tokens(await creator.join(session_id))
    assert [t["zone"] for t in tokens].count("bench") == BENCH_SLOTS
    eighth = next(t for t in tokens if t["zone"] == "board")
    assert (eighth["x"], eighth["y"]) == (0.5, 0.5)


async def test_moving_player_tokens_between_the_starting_area_and_the_board(new_player):
    creator = await new_player()
    session_id = await creator.create_as_dm()
    await join_as(new_player, session_id, "player", "Thorin")
    await join_as(new_player, session_id, "player", "Elara")
    thorin, elara = player_tokens(await creator.join(session_id))

    async def move(token, x, y, zone):
        return await creator.call("move_token", {"token_id": token["id"], "x": x, "y": y, "zone": zone})

    assert (await move(thorin, 4.5, 6.5, "board"))["ok"]        # onto the board
    assert (await move(elara, 0.5, 0.5, "bench"))["ok"]         # into Thorin's old slot
    assert await move(thorin, 0.5, 0.5, "bench") == TAKEN       # Elara's there now
    assert (await move(thorin, 6.5, 0.5, "bench"))["ok"]        # back, to the last slot
    assert await move(thorin, BENCH_SLOTS + 0.5, 0.5, "bench") == OFF_BOARD
    assert await move(thorin, 0.5, 1.5, "bench") == OFF_BOARD    # the starting area is one row
    assert (await creator.wait_for("token_moved"))["zone"] == "board"


async def test_monsters_cannot_go_in_the_starting_area(new_player):
    dm = await new_player()
    await dm.create_as_dm()
    goblin = await dm.add_goblin(2.5, 2.5)
    assert await dm.call("move_token", {"token_id": goblin["id"], "x": 3.5, "y": 0.5, "zone": "bench"}) == {
        "ok": False, "error": "Only player tokens can wait in the starting area."}


async def test_the_board_and_the_starting_area_have_separate_squares(new_player):
    creator = await new_player()
    session_id = await creator.create_as_dm()
    await join_as(new_player, session_id, "player", "Thorin")  # bench slot at (0.5, 0.5)
    # The same coordinates on the board are a different square, so a goblin fits there.
    await creator.add_goblin(0.5, 0.5)


def test_spot_for_new_player_prefers_the_starting_area():
    session = {"cols": 3, "rows": 2}
    bench = [{"id": str(i), "kind": "player", "zone": "bench", "x": i + 0.5, "y": 0.5}
             for i in range(BENCH_SLOTS)]
    assert spot_for_new_player([], session) == ("bench", 0.5, 0.5)
    assert spot_for_new_player(bench[:2], session) == ("bench", 2.5, 0.5)
    # Full: down the board's first column, then the next.
    corner = {"id": "x", "kind": "player", "zone": "board", "x": 0.5, "y": 0.5}
    assert spot_for_new_player(bench + [corner], session) == ("board", 0.5, 1.5)
    everywhere = bench + [{"id": f"b{c}{r}", "kind": "player", "zone": "board", "x": c + 0.5, "y": r + 0.5}
                          for c in range(3) for r in range(2)]
    assert spot_for_new_player(everywhere, session) is None


async def test_positions_saved_before_zones_are_on_the_board(redis):
    store = SessionStore(redis)
    session = await store.create_session("Old")
    await redis.hset(f"session:{session['id']}:tokens", "abc", json.dumps({"id": "abc", "kind": "monster", "monster": {}}))
    await redis.hset(f"session:{session['id']}:positions", "abc", json.dumps({"x": 1.5, "y": 1.5}))
    assert (await store.list_tokens(session["id"]))[0]["zone"] == "board"
