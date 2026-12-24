"""What each role may do with tokens: the DM runs monsters and can move or remove anything;
players move only their own token (anywhere); people without a role can only watch."""

NO_ROLE = {"ok": False, "error": "Choose whether you're the DM or a player first."}
DM_ADDS = {"ok": False, "error": "Only the DM can add monsters."}
DM_MOVES_MONSTERS = {"ok": False, "error": "Only the DM can move monsters."}
OWN_TOKEN_ONLY = {"ok": False, "error": "You can only move your own token."}
DM_REMOVES = {"ok": False, "error": "Only the DM can remove tokens."}


async def as_player(new_player, session_id: str, name: str):
    """A player in the session, and their token (which waits in the starting area)."""
    player = await new_player()
    await player.join(session_id)
    you = (await player.call("choose_role", {"role": "player", "name": name}))["you"]
    state = await player.join(session_id)
    token = next(t for t in state["tokens"] if t["kind"] == "player" and t["owner"] == you["id"])
    return player, token


def move(token: dict, x: float, y: float, zone: str = "board") -> dict:
    return {"token_id": token["id"], "x": x, "y": y, "zone": zone}


async def test_players_move_their_own_token_anywhere(new_player):
    dm = await new_player()
    session_id = await dm.create_as_dm()
    thorin, token = await as_player(new_player, session_id, "Thorin")

    assert (await thorin.call("move_token", move(token, 3.5, 4.5)))["ok"]           # onto the board
    assert (await thorin.call("move_token", move(token, 5.5, 4.5)))["ok"]           # around it
    assert (await thorin.call("move_token", move(token, 2.5, 0.5, "bench")))["ok"]  # and back


async def test_players_cannot_touch_other_tokens_or_monsters(new_player):
    dm = await new_player()
    session_id = await dm.create_as_dm()
    goblin = await dm.add_goblin(8.5, 8.5)
    thorin, thorins = await as_player(new_player, session_id, "Thorin")
    _, elaras = await as_player(new_player, session_id, "Elara")

    assert await thorin.call("move_token", move(elaras, 3.5, 3.5)) == OWN_TOKEN_ONLY
    assert await thorin.call("move_token", move(goblin, 3.5, 3.5)) == DM_MOVES_MONSTERS
    assert await thorin.call("add_token", {"monster_index": "goblin", "x": 1.5, "y": 1.5}) == DM_ADDS
    for token in (goblin, elaras, thorins):  # not even their own
        assert await thorin.call("remove_token", {"token_id": token["id"]}) == DM_REMOVES
    assert dm.received("token_moved") == [] and dm.received("token_removed") == []


async def test_the_dm_can_move_and_remove_any_token(new_player):
    dm = await new_player()
    session_id = await dm.create_as_dm()
    goblin = await dm.add_goblin(8.5, 8.5)
    _, thorins = await as_player(new_player, session_id, "Thorin")

    assert (await dm.call("move_token", move(thorins, 1.5, 1.5)))["ok"]   # e.g. into the fight
    assert (await dm.call("move_token", move(goblin, 9.5, 8.5)))["ok"]
    assert (await dm.call("remove_token", {"token_id": thorins["id"]}))["ok"]
    assert (await dm.call("remove_token", {"token_id": goblin["id"]}))["ok"]


async def test_without_a_role_you_can_only_watch(new_player):
    dm = await new_player()
    session_id = await dm.create_as_dm()
    goblin = await dm.add_goblin(8.5, 8.5)
    watcher = await new_player()
    await watcher.join(session_id)  # hasn't chosen DM or player yet

    assert await watcher.call("add_token", {"monster_index": "goblin", "x": 1.5, "y": 1.5}) == NO_ROLE
    assert await watcher.call("move_token", move(goblin, 1.5, 1.5)) == NO_ROLE
    assert await watcher.call("remove_token", {"token_id": goblin["id"]}) == NO_ROLE


async def test_nobody_can_place_monsters_before_there_is_a_dm(new_player):
    creator = await new_player()
    session_id = await creator.create()
    await creator.join(session_id)
    player, _ = await as_player(new_player, session_id, "Thorin")

    goblin = {"monster_index": "goblin", "x": 1.5, "y": 1.5}
    assert await creator.call("add_token", goblin) == NO_ROLE
    assert await player.call("add_token", goblin) == DM_ADDS
