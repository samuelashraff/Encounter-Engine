"""Roles: each person chooses to be the DM (one per session, first come first served) or a
player with a character name. The choice sticks to the player for the whole session."""
import asyncio
import json
from tests.helpers import PLAYER_HP, error


async def choose(someone, role: str, name: str | None = None) -> dict:
    payload = {"role": role} if name is None else {"role": role, "name": name, **PLAYER_HP}
    return await someone.call("choose_role", payload)


async def test_creating_a_session_does_not_make_you_the_dm(new_player):
    creator = await new_player(account=True)
    session_id = await creator.create()

    state = await creator.join(session_id)
    assert state["you"] is None
    assert state["players"] == []


async def test_first_to_choose_dm_gets_it_then_everyone_else_plays(new_player):
    player = await new_player(account=True)
    session_id = await player.create()  # a player can create the session before the DM arrives
    dm = await new_player(account=True)
    await dm.join(session_id)

    ack = await choose(dm, "dm")
    assert ack["ok"] and ack["you"]["role"] == "dm" and ack["you"]["name"] is None

    assert await choose(player, "dm") == error("dm_taken")
    ack = await choose(player, "player", "Thorin")
    assert ack["ok"] and ack["you"]["role"] == "player" and ack["you"]["name"] == "Thorin"

    # Everyone hears about the cast, the DM listed first.
    update = await dm.wait_for("players_changed", count=2)
    assert [(p["role"], p["name"], p["online"]) for p in update["players"]] == [
        ("dm", None, True), ("player", "Thorin", True)]

    # A newcomer sees the DM is taken when they join.
    newcomer = await new_player()
    state = await newcomer.join(session_id)
    assert state["you"] is None
    assert any(p["role"] == "dm" for p in state["players"])


async def test_simultaneous_dm_choices_have_one_winner(new_player):
    first = await new_player(account=True)
    session_id = await first.create()
    others = [await new_player(account=True) for _ in range(3)]  # being the DM needs an account
    for other in others:
        await other.join(session_id)

    acks = await asyncio.gather(*[choose(someone, "dm") for someone in [first, *others]])
    assert sum(ack["ok"] for ack in acks) == 1


async def test_your_role_is_kept_when_you_come_back(new_player):
    dm = await new_player(account=True)
    session_id = await dm.create()
    await dm.join(session_id)
    you = (await choose(dm, "dm"))["you"]

    # The same browser in a new tab (or after a reload) is still the DM.
    tab = await new_player(dm.player_id)
    assert (await tab.join(session_id))["you"] == you
    # Choosing again doesn't change anything: the first choice stands.
    assert (await choose(tab, "player", "Sneaky"))["you"] == you


async def test_players_need_a_valid_character_name(new_player):
    someone = await new_player(account=True)
    await someone.join(await someone.create())

    for payload in [{"role": "player"}, {"role": "player", "name": "   "},
                    {"role": "player", "name": "x" * 31}, {"role": "wizard"}]:
        ack = await someone.call("choose_role", payload)
        assert ack["ok"] is False, payload
    assert (await choose(someone, "player", "  Elara  "))["you"]["name"] == "Elara"


async def test_choosing_needs_a_session(new_player):
    someone = await new_player(account=True)
    assert await choose(someone, "dm") == error("not_in_session")


async def test_the_cast_shows_who_is_offline_and_never_reveals_player_ids(new_player):
    dm = await new_player(account=True)
    session_id = await dm.create()
    await dm.join(session_id)
    await choose(dm, "dm")
    player = await new_player()
    await player.join(session_id)
    await choose(player, "player", "Thorin")

    await player.sio.disconnect()
    # The DM has heard: their own choice, the player arriving, choosing, and now leaving.
    update = await dm.wait_for("players_changed", count=4)
    assert [(p["name"], p["online"]) for p in update["players"]] == [(None, True), ("Thorin", False)]

    # Each member has a public id; the player_id (which lets you act as that player) stays private.
    everything_sent = json.dumps(dm.events)
    assert player.player_id not in everything_sent and dm.player_id not in everything_sent
    assert all(len(p["id"]) == 8 for p in update["players"])
