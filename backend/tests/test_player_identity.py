"""#18: players are identified by a stable player_id, and sessions expire instead of vanishing."""
import asyncio

import pytest
import socketio

from store import DEFAULT_TTL_SECONDS, SessionStore


async def test_a_lone_player_can_reload_and_get_their_session_back(new_player):
    dm = await new_player()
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
    tab_one = await new_player()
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


async def test_an_empty_session_is_kept_with_an_expiry(new_player, redis):
    dm = await new_player()
    session_id = await dm.create_as_dm()
    await dm.add_goblin()

    for key in (f"session:{session_id}", f"session:{session_id}:tokens",
                f"session:{session_id}:positions", f"session:{session_id}:presence"):
        assert 0 < await redis.ttl(key) <= DEFAULT_TTL_SECONDS, key

    await dm.sio.disconnect()
    await asyncio.sleep(0.1)
    assert await redis.exists(f"session:{session_id}")
    assert await redis.ttl(f"session:{session_id}") > 0


async def test_activity_resets_the_expiry(redis):
    store = SessionStore(redis, ttl_seconds=100)
    session = await store.create_session("Ambush")
    await redis.expire(f"session:{session['id']}", 5)  # pretend time has passed

    token = {"id": store.new_token_id(), "kind": "monster", "monster": {}}
    await store.add_token(session["id"], token, 0.5, 0.5)
    assert await redis.ttl(f"session:{session['id']}") > 5

    for key in (f"session:{session['id']}", f"session:{session['id']}:tokens"):
        await redis.expire(key, 5)
    assert await store.move_token(session["id"], token["id"], 0.1, 0.1)
    assert await redis.ttl(f"session:{session['id']}") > 5
    assert await redis.ttl(f"session:{session['id']}:tokens") > 5


async def test_an_expired_session_is_reported_clearly(new_player, redis):
    dm = await new_player()
    session_id = await dm.create()
    await redis.delete(*[key async for key in redis.scan_iter(match=f"session:{session_id}*")])

    assert await dm.call("add_token", {"monster_index": "goblin", "x": 0.5, "y": 0.5}) == {
        "ok": False, "error": "This session no longer exists."}
    assert await (await new_player()).call("join_session", {"session_id": session_id}) == {
        "ok": False, "error": "Session not found."}


async def test_connecting_without_a_valid_player_id_is_refused(server_url):
    for auth in (None, {}, {"player_id": "not-a-uuid"}):
        client = socketio.AsyncClient(reconnection=False)
        with pytest.raises(socketio.exceptions.ConnectionError):
            await client.connect(server_url, transports=["websocket"], auth=auth)


async def test_stale_presence_is_cleared(redis):
    """At startup no sockets are connected, so recorded presence from before a restart is stale."""
    store = SessionStore(redis)
    session = await store.create_session("Ambush")
    await store.add_presence(session["id"], "11111111-1111-4111-8111-111111111111")
    assert await store.player_count(session["id"]) == 1

    assert await store.clear_presence() == 1
    assert await store.player_count(session["id"]) == 0
    assert await store.session_exists(session["id"])  # the session itself survives


async def test_players_already_in_another_session_move_over_cleanly(new_player):
    dm = await new_player()
    first = await dm.create("First")
    player = await new_player()
    await player.join(first)

    second = await dm.create("Second")
    assert (await player.wait_for("players_changed", count=1))["num_players"] == 1
    assert (await (await new_player()).join(second))["num_players"] == 2
