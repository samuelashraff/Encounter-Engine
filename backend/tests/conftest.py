import asyncio

import fakeredis
import httpx
import pytest
import uvicorn

from main import create_app
from monsters import MonsterCatalog
from tests.helpers import RAW_MONSTERS, Player, client_factory


@pytest.fixture
def redis():
    return fakeredis.FakeAsyncRedis(decode_responses=True)


@pytest.fixture
async def catalog():
    catalog = MonsterCatalog(None, client_factory(
        lambda request: httpx.Response(200, json={"data": {"monsters": RAW_MONSTERS}})))
    assert await catalog.load()
    return catalog


@pytest.fixture
async def server_url(redis, catalog):
    """Run the real app in-process on a random port, backed by fake Redis."""
    server = uvicorn.Server(uvicorn.Config(
        create_app(redis=redis, catalog=catalog), host="127.0.0.1", port=0, log_level="warning"))
    task = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.01)
    port = server.servers[0].sockets[0].getsockname()[1]
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    await task


@pytest.fixture
async def new_player(server_url):
    """Factory for connected players (pass a player_id to open another tab for the same player).

    All are disconnected at the end of the test.
    """
    players = []

    async def connect(player_id: str | None = None) -> Player:
        player = Player(player_id)
        await player.connect(server_url)
        players.append(player)
        return player

    yield connect
    for player in players:
        if player.sio.connected:
            await player.sio.disconnect()
