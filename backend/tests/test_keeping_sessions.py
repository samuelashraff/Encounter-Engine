"""Keeping sessions: a session belongs to the account that created it, is kept until that account
deletes it, and shows up in its owner's "My sessions"."""
from store import SessionStore
from tests.helpers import MISSING_ID, PLAYER_HP, error, make_idle


async def test_sessions_with_an_owner_never_expire(new_player, engine):
    dm = await new_player(account=True)
    code = await dm.create_as_dm()
    await dm.add_goblin()
    await make_idle(engine, code, 365 * 24 * 60 * 60)  # untouched for a year

    assert await SessionStore(engine).delete_expired() == 0
    state = await (await new_player()).join(code)
    assert len(state["tokens"]) == 1


async def test_my_sessions_lists_what_you_created_most_recently_active_first(new_player, engine):
    dm = await new_player(account=True)
    first = await dm.create("Goblin ambush")
    second = await dm.create("Dragon's lair")
    await make_idle(engine, second, 60)  # the first one was active more recently
    await (await new_player(account=True)).create("Someone else's")

    sessions = (await dm.call("list_my_sessions"))["sessions"]
    assert [(s["code"], s["title"]) for s in sessions] == [(first, "Goblin ambush"), (second, "Dragon's lair")]
    assert {"created_at", "updated_at"} <= sessions[0].keys()


async def test_my_sessions_shows_who_is_in_each(new_player):
    dm = await new_player(account=True)
    code = await dm.create()
    await dm.call("leave_session")
    assert (await dm.call("list_my_sessions"))["sessions"][0]["online"] == 0

    await (await new_player()).join(code)
    assert (await dm.call("list_my_sessions"))["sessions"][0]["online"] == 1


async def test_guests_have_no_sessions_to_list_or_delete(new_player):
    dm = await new_player(account=True)
    code = await dm.create()
    guest = await new_player()
    assert await guest.call("list_my_sessions") == error("login_required")
    assert await guest.call("delete_session", {"code": code}) == error("login_required")


async def test_deleting_a_session_sends_everyone_in_it_home(new_player):
    dm = await new_player(account=True)
    code = await dm.create_as_dm()
    await dm.add_goblin()
    player = await new_player()
    await player.join(code)
    assert (await player.call("choose_role", {"role": "player", "name": "Thorin", **PLAYER_HP}))["ok"]

    assert (await dm.call("delete_session", {"code": code}))["ok"]
    assert await player.wait_for("session_deleted") == {"code": code}

    assert await player.call("move_token", {"token_id": MISSING_ID, "x": 1.5, "y": 1.5}) == error("session_expired")
    assert await (await new_player()).call("join_session", {"code": code}) == error("session_not_found")
    assert (await dm.call("list_my_sessions"))["sessions"] == []


async def test_only_the_owner_can_delete_a_session(new_player):
    owner = await new_player(account=True)
    code = await owner.create()
    other_dm = await new_player(account=True)

    assert await other_dm.call("delete_session", {"code": code}) == error("not_session_owner")
    assert await other_dm.call("delete_session", {"code": "0" * 8}) == error("session_not_found")
    assert (await (await new_player()).join(code))["ok"]  # still there
