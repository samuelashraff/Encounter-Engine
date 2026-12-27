"""#18: players are identified by a stable player_id, and sessions expire instead of vanishing."""
import asyncio

import pytest
import socketio

from store import SessionStore
from tests.helpers import error, make_idle


async def test_a_lone_player_can_reload_and_get_their_session_back(new_player):
    dm = await new_player(account=True)
    session_id = await dm.create_as_dm("Goblin ambush")
    token = await dm.add_goblin(0.3, 0.4)

    await dm.sio.disconnect()             # the page unloads...
    await asyncio.sleep(0.1)
    reloaded = await new_player(dm.player_id)  # ...and comes back with the same player_id

    state = await reloaded.join(session_id)
    assert state["session"]["title"] == "Goblin ambush"
    assert [(t["id"], t["x"], t["y"]) for t in state["tokens"]] == [(token["id"], 0.3, 0.4)]
    assert state["num_players"] == 1


async def test_two_tabs_of_the_same_player_count_once(new_player):
    tab_one = await new_player(account=True)
    session_id = await tab_one.create()
    tab_two = await new_player(tab_one.player_id)
    assert (await tab_two.join(session_id))["num_players"] == 1

    friend = await new_player()
    assert (await friend.join(session_id))["num_players"] == 2

    # Closing one tab doesn't make the player leave; closing their last one does.
    await tab_one.sio.disconnect()
    assert (await friend.wait_for("players_changed", count=1))["num_players"] == 2
    await tab_two.sio.disconnect()
    assert (await friend.wait_for("players_changed", count=2))["num_players"] == 1


async def test_an_empty_session_is_kept(new_player, store):
    dm = await new_player(account=True)
    session_id = await dm.create_as_dm()
    await dm.add_goblin()

    await dm.sio.disconnect()  # everyone has left...
    await asyncio.sleep(0.1)
    assert await store.get_session(session_id) is not None  # ...but the session stays
    assert len(await store.list_tokens(session_id)) == 1


async def test_sessions_expire_after_a_while_without_activity(engine):
    store = SessionStore(engine, ttl_seconds=100)
    session = await store.create_session("Ambush")
    token = {"id": store.new_token_id(), "kind": "monster", "monster": {}}
    await store.add_token(session["id"], token, 0.5, 0.5)

    await make_idle(engine, session["id"], 95)  # nearly expired...
    assert await store.move_token(session["id"], token["id"], 1.5, 0.5)  # ...activity resets it
    await make_idle(engine, session["id"], 50)
    assert await store.get_session(session["id"]) is not None

    await make_idle(engine, session["id"], 101)  # now idle for longer than the limit
    assert await store.get_session(session["id"]) is None  # gone straight away
    assert await store.delete_expired() == 1                 # and its rows are cleaned up
    assert await store.list_tokens(session["id"]) == []


async def test_an_expired_session_is_reported_clearly(new_player, engine):
    dm = await new_player(account=True)
    session_id = await dm.create()
    await make_idle(engine, session_id, 10 * 24 * 60 * 60)

    assert await dm.call("add_token", {"monster_index": "goblin", "x": 0.5, "y": 0.5}) == error("session_expired")
    assert await (await new_player()).call("join_session", {"session_id": session_id}) == error("session_not_found")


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
