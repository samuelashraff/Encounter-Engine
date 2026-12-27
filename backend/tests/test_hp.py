"""Hit points: monsters start at their catalog HP and players join with theirs. The DM sees
every token's HP; players see every player's HP, but of a monster only whether it's down.
The DM can change anyone's HP, a player only their own."""
import json

from sqlalchemy import text

from tests.helpers import error

GOBLIN_FULL = {"current": 7, "max": 7}


async def join_as_player(new_player, session_id: str, name: str, max_hp: int = 30, current_hp: int = 24):
    """A player in the session, their member record and their token."""
    player = await new_player()
    await player.join(session_id)
    ack = await player.call("choose_role", {"role": "player", "name": name,
                                            "max_hp": max_hp, "current_hp": current_hp})
    assert ack["ok"], ack
    state = await player.join(session_id)
    token = next(t for t in state["tokens"] if t["kind"] == "player" and t["owner"] == ack["you"]["id"])
    return player, token


def change(token: dict, delta: int) -> dict:
    return {"token_id": token["id"], "delta": delta}


async def test_monster_hp_numbers_only_reach_the_dm(new_player):
    dm = await new_player(account=True)
    session_id = await dm.create_as_dm()
    thorin, _ = await join_as_player(new_player, session_id, "Thorin")
    goblin = await dm.add_goblin(5.5, 5.5)

    assert goblin["hp"] == GOBLIN_FULL                                     # the DM sees it all
    seen_by_thorin = await thorin.wait_for("token_added", count=2)          # his own token, then the goblin
    assert seen_by_thorin["id"] == goblin["id"] and seen_by_thorin["hp"] == {"down": False}
    assert "hp" not in seen_by_thorin["monster"]  # not even the catalog's max HP
    state = await thorin.join(session_id)
    assert next(t for t in state["tokens"] if t["id"] == goblin["id"])["hp"] == {"down": False}

    await dm.call("change_hp", change(goblin, -3))
    assert (await dm.wait_for("hp_changed"))["hp"] == {"current": 4, "max": 7}
    assert (await thorin.wait_for("hp_changed"))["hp"] == {"down": False}  # not even "bloodied"

    # Nothing Thorin's browser received gives the goblin's numbers away.
    for name, data in thorin.events:
        sent = json.dumps(data)
        if goblin["id"] in sent:
            assert "current" not in sent and "max" not in sent and '"hp": 7' not in sent, (name, data)


async def test_everyone_sees_player_hp(new_player):
    dm = await new_player(account=True)
    session_id = await dm.create_as_dm()
    thorin, thorins = await join_as_player(new_player, session_id, "Thorin", max_hp=30, current_hp=24)
    elara, _ = await join_as_player(new_player, session_id, "Elara")

    assert thorins["hp"] == {"current": 24, "max": 30}  # current can start below max
    for someone in (dm, elara):
        state = await someone.join(session_id)
        assert next(t for t in state["tokens"] if t["id"] == thorins["id"])["hp"] == {"current": 24, "max": 30}


async def test_joining_as_a_player_needs_valid_hp(new_player):
    someone = await new_player(account=True)
    await someone.join(await someone.create())

    async def choose(**hp):
        return await someone.call("choose_role", {"role": "player", "name": "Thorin", **hp})

    assert await choose() == error("hp_required")
    assert await choose(max_hp=10) == error("hp_required")
    assert await choose(max_hp=10, current_hp=11) == error("hp_out_of_range")
    assert (await choose(max_hp=0, current_hp=0))["error"]["code"] == "invalid_request"
    assert (await choose(max_hp=10, current_hp=-1))["error"]["code"] == "invalid_request"
    assert (await choose(max_hp=10, current_hp=0))["ok"]  # joining while down is allowed


async def test_damage_and_healing_stay_between_zero_and_max(new_player):
    dm = await new_player(account=True)
    session_id = await dm.create_as_dm()
    thorin, _ = await join_as_player(new_player, session_id, "Thorin")
    goblin = await dm.add_goblin(5.5, 5.5)

    assert (await dm.call("change_hp", change(goblin, -3)))["hp"] == {"current": 4, "max": 7}
    assert (await dm.call("change_hp", change(goblin, -10)))["hp"] == {"current": 0, "max": 7}
    assert (await thorin.wait_for("hp_changed", count=2))["hp"] == {"down": True}
    assert (await dm.call("change_hp", change(goblin, 100)))["hp"] == GOBLIN_FULL


async def test_who_can_change_hp(new_player):
    dm = await new_player(account=True)
    session_id = await dm.create_as_dm()
    goblin = await dm.add_goblin(5.5, 5.5)
    thorin, thorins = await join_as_player(new_player, session_id, "Thorin")
    _, elaras = await join_as_player(new_player, session_id, "Elara")
    watcher = await new_player()
    await watcher.join(session_id)

    assert (await thorin.call("change_hp", change(thorins, -5)))["hp"] == {"current": 19, "max": 30}
    assert await thorin.call("change_hp", change(elaras, -5)) == error("own_hp_only")
    assert await thorin.call("change_hp", change(goblin, -5)) == error("only_dm_edits_monster_hp")
    assert await watcher.call("change_hp", change(thorins, -5)) == error("no_role")
    assert (await dm.call("change_hp", change(thorins, 3)))["hp"] == {"current": 22, "max": 30}
    assert await dm.call("change_hp", {"token_id": "0" * 12, "delta": 1}) == error("token_not_found")


async def test_setting_hp_outright(new_player):
    dm = await new_player(account=True)
    session_id = await dm.create_as_dm()
    thorin, thorins = await join_as_player(new_player, session_id, "Thorin")

    # e.g. after levelling up
    ack = await thorin.call("set_hp", {"token_id": thorins["id"], "current": 31, "max": 35})
    assert ack["hp"] == {"current": 31, "max": 35}
    assert (await dm.wait_for("hp_changed"))["hp"] == {"current": 31, "max": 35}
    assert await thorin.call("set_hp", {"token_id": thorins["id"], "current": 36, "max": 35}) == error(
        "hp_out_of_range")


async def test_tokens_from_before_hp_existed(new_player, engine):
    dm = await new_player(account=True)
    session_id = await dm.create_as_dm()
    goblin = await dm.add_goblin(5.5, 5.5)
    # Forget its HP, as for a token placed before HP was tracked.
    async with engine.begin() as conn:
        await conn.execute(text("UPDATE tokens SET hp_current = NULL, hp_max = NULL"))
    assert (await dm.join(session_id))["tokens"][0]["hp"] is None

    assert await dm.call("change_hp", change(goblin, -1)) == error("hp_not_set")
    assert (await dm.call("set_hp", {"token_id": goblin["id"], "current": 5, "max": 7}))["ok"]
    assert (await dm.call("change_hp", change(goblin, -1)))["hp"] == {"current": 4, "max": 7}


async def test_a_replaced_player_token_starts_with_the_hp_they_joined_with(new_player, store):
    dm = await new_player(account=True)
    session_id = await dm.create_as_dm()
    thorin, thorins = await join_as_player(new_player, session_id, "Thorin", max_hp=30, current_hp=24)
    await thorin.call("change_hp", change(thorins, -14))

    assert (await dm.call("remove_token", {"token_id": thorins["id"]}))["ok"]
    assert all(t["id"] != thorins["id"] for t in await store.list_tokens(session_id))  # HP and all

    back = await new_player(thorin.player_id)
    state = await back.join(session_id)
    replacement = next(t for t in state["tokens"] if t["kind"] == "player")
    assert replacement["id"] != thorins["id"] and replacement["hp"] == {"current": 24, "max": 30}


async def test_dm_sockets_see_full_hp_after_choosing_the_role(new_player):
    """A socket moves to the DM's view as soon as it takes the role, without rejoining."""
    dm = await new_player(account=True)
    session_id = await dm.create()
    await dm.join(session_id)                     # joins as a "table" viewer, with no role yet
    await dm.call("choose_role", {"role": "dm"})  # now the DM
    goblin = await dm.add_goblin(5.5, 5.5)
    assert goblin["hp"] == GOBLIN_FULL
    assert (await dm.wait_for("token_added"))["hp"] == GOBLIN_FULL  # the broadcast, too
