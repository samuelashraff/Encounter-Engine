"""Shared test data and helpers."""
import asyncio
import uuid

import httpx
import socketio
from sqlalchemy import text

# Monsters as the D&D 5e GraphQL API returns them.
RAW_MONSTERS = [
    {"index": "goblin", "name": "Goblin", "image": "/api/images/monsters/goblin.png",
     "hit_points": 7, "type": "humanoid", "challenge_rating": 0.25, "size": "Small"},
    {"index": "aboleth", "name": "Aboleth", "image": None,
     "hit_points": 135, "type": "aberration", "challenge_rating": 10, "size": "Large"},
]

GOBLIN = {"index": "goblin", "name": "Goblin", "image": "/api/images/monsters/goblin.png",
          "hp": 7, "type": "humanoid", "cr": 0.25, "size": "small"}


# What a player joins with when a test doesn't care about their HP.
PLAYER_HP = {"max_hp": 20, "current_hp": 20}


async def make_idle(engine, session_id: str, seconds: int) -> None:
    """Pretend nothing has happened in the session for `seconds` (for expiry tests)."""
    async with engine.begin() as conn:
        await conn.execute(text("UPDATE sessions SET updated_at = now() - make_interval(secs => :s) WHERE id = :id"),
                           {"s": seconds, "id": session_id})


def error(code: str) -> dict:
    """The reply to a request that failed with the given error code (see exceptions.py)."""
    return {"ok": False, "error": {"code": code}}


def client_factory(handler):
    """Make MonsterCatalog's HTTP client answer from `handler` instead of the network."""
    def factory(**kwargs):
        return httpx.AsyncClient(transport=httpx.MockTransport(handler), **kwargs)
    return factory


# What test accounts sign up with (it meets the password rule).
PASSWORD = "dragons4ever"


async def sign_up(server_url: str, display_name: str = "Mira") -> tuple[dict, str]:
    """A new account with a unique email: returns its user and login token (the cookie)."""
    async with httpx.AsyncClient(base_url=server_url) as client:
        response = await client.post("/auth/signup", json={
            "email": f"{uuid.uuid4().hex[:12]}@example.com", "password": PASSWORD, "display_name": display_name})
    assert response.status_code == 201, response.text
    return response.json()["user"], response.cookies["ee_login"]


class Player:
    """A Socket.IO client (one browser tab) that records every broadcast it receives.

    Tabs created with the same player_id behave like the same browser: same player. A player
    with a login token is logged in (creating sessions and being the DM need that).
    """

    def __init__(self, player_id: str | None = None, login_token: str | None = None):
        self.player_id = player_id or str(uuid.uuid4())
        self.login_token = login_token
        self.sio = socketio.AsyncClient(reconnection=False)
        self.events: list[tuple[str, object]] = []

        @self.sio.on("*")
        async def record(event, data=None):
            self.events.append((event, data))

    async def connect(self, url: str):
        # Browsers send the login cookie with the socket's connection request.
        headers = {"Cookie": f"ee_login={self.login_token}"} if self.login_token else {}
        await self.sio.connect(url, transports=["websocket"], auth={"player_id": self.player_id},
                               headers=headers)

    async def call(self, event: str, data: dict | None = None) -> dict:
        """Emit an event and return the server's acknowledgement."""
        return await self.sio.call(event, data if data is not None else {}, timeout=5)

    def received(self, event: str) -> list:
        return [data for name, data in self.events if name == event]

    async def wait_for(self, event: str, count: int = 1, timeout: float = 2):
        """Wait until `event` has arrived `count` times and return the last payload."""
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout
        while len(self.received(event)) < count:
            if loop.time() > deadline:
                raise AssertionError(f"expected {count}x {event!r}, got {self.events}")
            await asyncio.sleep(0.01)
        return self.received(event)[count - 1]

    async def create(self, title: str = "Goblin ambush") -> str:
        ack = await self.call("create_session", {"title": title})
        assert ack["ok"], ack
        return ack["session"]["id"]

    async def create_as_dm(self, title: str = "Goblin ambush") -> str:
        """Create a session and take its DM role, which placing monsters needs."""
        session_id = await self.create(title)
        ack = await self.call("choose_role", {"role": "dm"})
        assert ack["ok"], ack
        return session_id

    async def join(self, session_id: str) -> dict:
        ack = await self.call("join_session", {"session_id": session_id})
        assert ack["ok"], ack
        return ack

    async def add_goblin(self, x: float = 0.5, y: float = 0.5) -> dict:
        ack = await self.call("add_token", {"monster_index": "goblin", "x": x, "y": y})
        assert ack["ok"], ack
        return ack["token"]
