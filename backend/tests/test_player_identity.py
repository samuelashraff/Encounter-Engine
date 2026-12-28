"""#18: players are identified by a stable player_id, and sessions without an owner expire
instead of vanishing (owned ones are kept: test_keeping_sessions.py)."""
import asyncio

import pytest
import socketio

from models.monsters import Monster
from models.tokens import MonsterToken
from store import SessionStore
from tests.helpers import error, make_idle, make_ownerless, session_id_for


async def test_a_lone_player_can_reload_and_get_their_session_back(new_player):
    dm = await new_player(account=True)
    code = await dm.create_as_dm("Goblin ambush")
    token = await dm.add_goblin(0.3, 0.4)

    await dm.sio.disconnect()             # the page unloads...
    await asyncio.sleep(0.1)
    reloaded = await new_player(dm.player_id)  # ...and comes back with the same player_id

    state = await reloaded.join(code)
    assert state["session"]["title"] == "Goblin ambush"
    assert [(t["id"], t["x"], t["y"]) for t in state["tokens"]] == [(token["id"], 0.3, 0.4)]
    assert state["num_players"] == 1


async def test_two_tabs_of_the_same_player_count_once(new_player):
    tab_one = await new_player(account=True)
    code = await tab_one.create()
    tab_two = await new_player(tab_one.player_id)
    assert (await tab_two.join(code))["num_players"] == 1

    friend = await new_player()
    assert (await friend.join(code))["num_players"] == 2

    # Closing one tab doesn't make the player leave; closing their last one does.
    await tab_one.sio.disconnect()
    assert (await friend.wait_for("players_changed", count=1))["num_players"] == 2
    await tab_two.sio.disconnect()
    assert (await friend.wait_for("players_changed", count=2))["num_players"] == 1


async def test_an_empty_session_is_kept(new_player, store):
    dm = await new_player(account=True)
    code = await dm.create_as_dm()
    await dm.add_goblin()

    await dm.sio.disconnect()  # everyone has left...
    await asyncio.sleep(0.1)
    assert await store.find_session(code) is not None  # ...but the session stays
    assert len(await store.list_tokens(await session_id_for(store, code))) == 1


async def test_sessions_without_an_owner_expire_after_a_while_without_activity(engine):
    store = SessionStore(engine, ttl_seconds=100)
    session = await store.create_session("Ambush")
    token = MonsterToken(id=store.new_token_id(), monster=Monster(index="goblin", name="Goblin"), x=0.5, y=0.5)
    await store.add_token(session.id, token)

    await make_idle(engine, session.code, 95)  # nearly expired...
    assert await store.move_token(session.id, token.id, 1.5, 0.5)  # ...activity resets it
    await make_idle(engine, session.code, 50)
    assert await store.get_session(session.id) is not None

    await make_idle(engine, session.code, 101)  # now idle for longer than the limit
    assert await store.get_session(session.id) is None  # gone straight away
    assert await store.delete_expired() == 1                 # and its rows are cleaned up
    assert await store.list_tokens(session.id) == []


async def test_an_expired_session_is_reported_clearly(new_player, engine):
    dm = await new_player(account=True)
    code = await dm.create()
    await make_ownerless(engine, code)  # e.g. from before accounts
    await make_idle(engine, code, 10 * 24 * 60 * 60)

    assert await dm.call("add_token", {"monster_index": "goblin", "x": 0.5, "y": 0.5}) == error("session_expired")
    assert await (await new_player()).call("join_session", {"code": code}) == error("session_not_found")


async def test_connecting_without_a_valid_player_id_is_refused(server_url):
    for auth in (None, {}, {"player_id": "not-a-uuid"}):
        client = socketio.AsyncClient(reconnection=False)
        with pytest.raises(socketio.exceptions.ConnectionError):
            await client.connect(server_url, transports=["websocket"], auth=auth)



async def test_players_already_in_another_session_move_over_cleanly(new_player):
    dm = await new_player(account=True)
    first = await dm.create("First")
    player = await new_player()
    await player.join(first)

    second = await dm.create("Second")
    assert (await player.wait_for("players_changed", count=1))["num_players"] == 1
    assert (await (await new_player()).join(second))["num_players"] == 2
