"""Saved encounters: the DM saves the monsters on the board in their account, and loads them onto
any session they run later."""
from tests.helpers import PLAYER_HP, error


async def dm_with_goblins(new_player, *positions, title="Goblin ambush", login_token=None):
    """A logged-in DM in a new session, with a goblin at each position."""
    dm = await new_player(account=login_token is None, login_token=login_token)
    code = await dm.create_as_dm(title)
    for x, y in positions:
        await dm.add_goblin(x, y)
    return dm, code


async def save(dm, name="Goblin ambush") -> dict:
    ack = await dm.call("save_encounter", {"name": name})
    assert ack["ok"], ack
    return ack


def monsters_in(state_or_tokens) -> list[dict]:
    tokens = state_or_tokens["tokens"] if isinstance(state_or_tokens, dict) else state_or_tokens
    return [t for t in tokens if t["kind"] == "monster"]


async def test_saving_and_listing_encounters(new_player):
    dm, _ = await dm_with_goblins(new_player, (0.5, 0.5), (3.5, 2.5))

    saved = await save(dm, "  Goblin ambush  ")
    assert saved["replaced"] is False
    encounter = saved["encounter"]
    assert (encounter["name"], encounter["monster_count"]) == ("Goblin ambush", 2)

    assert (await dm.call("list_encounters"))["encounters"] == [encounter]


async def test_saving_under_the_same_name_replaces_the_encounter(new_player):
    dm, _ = await dm_with_goblins(new_player, (0.5, 0.5))
    first = (await save(dm))["encounter"]
    await dm.add_goblin(5.5, 5.5)

    again = await save(dm)
    assert again["replaced"] is True
    assert again["encounter"]["id"] == first["id"] and again["encounter"]["monster_count"] == 2
    await save(dm, "Another one")
    assert [e["name"] for e in (await dm.call("list_encounters"))["encounters"]] == ["Another one", "Goblin ambush"]


async def test_an_empty_board_has_nothing_to_save(new_player):
    dm, _ = await dm_with_goblins(new_player)
    assert await dm.call("save_encounter", {"name": "Nothing"}) == error("nothing_to_save")


async def test_loading_replaces_the_monsters_and_brings_them_back_at_full_health(new_player):
    dm, first_session = await dm_with_goblins(new_player, (0.5, 0.5), (3.5, 2.5))
    wounded = monsters_in(await dm.join(first_session))[0]
    assert (await dm.call("change_hp", {"token_id": wounded["id"], "delta": -5}))["ok"]
    encounter = (await save(dm))["encounter"]

    # The same DM, another night: a new session that already has a monster on the board.
    code = await dm.create_as_dm("Next session")
    old = await dm.add_goblin(9.5, 9.5)
    player = await new_player()
    await player.join(code)

    ack = await dm.call("load_encounter", {"encounter_id": encounter["id"]})
    assert ack == {"ok": True, "placed": 2, "skipped": 0}

    monsters = monsters_in(await dm.join(code))
    assert sorted((m["x"], m["y"]) for m in monsters) == [(0.5, 0.5), (3.5, 2.5)]
    assert all(m["hp"] == {"current": 7, "max": 7} for m in monsters)  # the wounded one too
    assert old["id"] not in {m["id"] for m in monsters}

    # Everyone else sees it happen, with only what they may see of a monster's HP.
    assert (await player.wait_for("token_removed"))["token_id"] == old["id"]
    added = await player.wait_for("token_added", count=2)
    assert added["hp"] == {"down": False} and "hp" not in added["monster"]


async def test_monsters_whose_space_a_player_holds_are_skipped(new_player):
    dm, _ = await dm_with_goblins(new_player, (0.5, 0.5), (3.5, 2.5))
    encounter = (await save(dm))["encounter"]

    code = await dm.create_as_dm("Next session")
    player = await new_player()
    await player.join(code)
    you = (await player.call("choose_role", {"role": "player", "name": "Thorin", **PLAYER_HP}))["you"]
    token = next(t for t in (await dm.join(code))["tokens"] if t.get("owner") == you["id"])
    assert (await dm.call("move_token", {"token_id": token["id"], "x": 3.5, "y": 2.5}))["ok"]

    assert await dm.call("load_encounter", {"encounter_id": encounter["id"]}) == {"ok": True, "placed": 1, "skipped": 1}
    state = await dm.join(code)
    assert [(m["x"], m["y"]) for m in monsters_in(state)] == [(0.5, 0.5)]
    assert any(t["kind"] == "player" and (t["x"], t["y"]) == (3.5, 2.5) for t in state["tokens"])  # untouched


async def test_only_the_dm_saves_and_loads_encounters(new_player):
    dm, code = await dm_with_goblins(new_player, (0.5, 0.5))
    encounter = (await save(dm))["encounter"]

    # A player with an account of their own (e.g. a DM playing in someone's one-shot).
    player = await new_player(account=True)
    await player.join(code)
    assert await player.call("save_encounter", {"name": "Mine now"}) == error("no_role")
    assert (await player.call("choose_role", {"role": "player", "name": "Thorin", **PLAYER_HP}))["ok"]
    assert await player.call("save_encounter", {"name": "Mine now"}) == error("only_dm_encounters")
    assert await player.call("load_encounter", {"encounter_id": encounter["id"]}) == error("only_dm_encounters")

    guest = await new_player()
    assert await guest.call("list_encounters") == error("login_required")


async def test_encounters_belong_to_one_account(new_player):
    dm, _ = await dm_with_goblins(new_player, (0.5, 0.5))
    encounter = (await save(dm))["encounter"]

    other_dm, _ = await dm_with_goblins(new_player, (4.5, 4.5), title="Their session")
    assert (await other_dm.call("list_encounters"))["encounters"] == []
    assert await other_dm.call("load_encounter", {"encounter_id": encounter["id"]}) == error("encounter_not_found")
    assert await other_dm.call("delete_encounter", {"encounter_id": encounter["id"]}) == error("encounter_not_found")

    # The same account on another device has them all.
    laptop, _ = await dm_with_goblins(new_player, login_token=dm.login_token, title="On the laptop")
    assert [e["id"] for e in (await laptop.call("list_encounters"))["encounters"]] == [encounter["id"]]


async def test_deleting_an_encounter(new_player):
    dm, _ = await dm_with_goblins(new_player, (0.5, 0.5))
    encounter = (await save(dm))["encounter"]

    assert (await dm.call("delete_encounter", {"encounter_id": encounter["id"]}))["ok"]
    assert (await dm.call("list_encounters"))["encounters"] == []
    assert await dm.call("load_encounter", {"encounter_id": encounter["id"]}) == error("encounter_not_found")
