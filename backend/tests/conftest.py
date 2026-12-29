import asyncio
import os
from pathlib import Path

import httpx
import pytest
import uvicorn
from alembic import command
from alembic.config import Config
from sqlalchemy import make_url, text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

from main import create_app
from monsters import MonsterCatalog
from store import SessionStore
from tests.helpers import RAW_MONSTERS, Player, client_factory, sign_up

# A PostgreSQL database the tests may wipe. Never point this at real data.
TEST_DATABASE_URL = os.getenv(
    "TEST_DATABASE_URL", "postgresql+asyncpg://encounter:encounter@localhost:5433/encounter_test")


async def create_test_database_if_missing() -> None:
    """Create the test database on its server if it isn't there yet, so the tests work against
    any Postgres (the test user needs permission to create databases)."""
    url = make_url(TEST_DATABASE_URL)
    # CREATE DATABASE can't run in a transaction, so connect in autocommit mode, to the
    # "postgres" database every server has.
    server = create_async_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT", poolclass=NullPool)
    try:
        async with server.connect() as conn:
            exists = await conn.scalar(text("SELECT 1 FROM pg_database WHERE datname = :name"),
                                       {"name": url.database})
            if not exists:
                name = conn.dialect.identifier_preparer.quote(url.database)
                await conn.execute(text(f"CREATE DATABASE {name}"))
    finally:
        await server.dispose()


@pytest.fixture(scope="session", autouse=True)
def migrated_database():
    """Once per run: create the test database if needed, then undo and redo every migration,
    so the schema is exactly what the migrations build (and the downgrades get exercised too)."""
    asyncio.run(create_test_database_if_missing())
    alembic = Config()
    alembic.set_main_option("script_location", str(Path(__file__).resolve().parents[1] / "migrations"))
    alembic.set_main_option("sqlalchemy.url", TEST_DATABASE_URL)
    command.downgrade(alembic, "base")
    command.upgrade(alembic, "head")


@pytest.fixture
async def engine():
    """The test database, emptied before each test. (NullPool: every test has its own event
    loop, and database connections can't be shared between loops.)"""
    engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    async with engine.begin() as conn:
        await conn.execute(text(
            "TRUNCATE sessions, members, tokens, monster_catalog, users, auth_sessions, encounters, combats CASCADE"))
    yield engine
    await engine.dispose()


@pytest.fixture
def store(engine):
    """Direct access to the database, as the app sees it (presence aside: that's per store)."""
    return SessionStore(engine)


@pytest.fixture
async def catalog():
    catalog = MonsterCatalog(None, client_factory(
        lambda request: httpx.Response(200, json={"data": {"monsters": RAW_MONSTERS}})))
    assert await catalog.load()
    return catalog


@pytest.fixture
async def server_url(engine, catalog):
    """Run the real app in-process on a random port, backed by the test database."""
    server = uvicorn.Server(uvicorn.Config(
        create_app(engine=engine, catalog=catalog), host="127.0.0.1", port=0, log_level="warning"))
    task = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.01)
    port = server.servers[0].sockets[0].getsockname()[1]
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    await task


@pytest.fixture
async def new_player(server_url):
    """Factory for connected players: guests by default; account=True signs up a fresh account
    and logs in (creating sessions and being the DM need that); login_token logs in to an
    existing one (e.g. the same account on another device). Pass a player_id to open another
    tab for the same browser. All are disconnected at the end of the test.
    """
    players = []

    async def connect(player_id: str | None = None, *, account: bool = False,
                      login_token: str | None = None) -> Player:
        user = None
        if account:
            user, login_token = await sign_up(server_url)
        player = Player(player_id, login_token)
        player.user = user
        await player.connect(server_url)
        players.append(player)
        return player

    yield connect
    for player in players:
        if player.sio.connected:
            await player.sio.disconnect()
