"""All database access for sessions and tokens (PostgreSQL; the schema is in db.py).

Sessions are never deleted when they empty: they expire after `ttl_seconds` without activity.
Every change bumps the session's updated_at; an expired session is treated as gone straight
away, and delete_expired() (run periodically by main.py) removes its rows.

Changes that depend on the board as it stands ("is that space free? -> put the token there")
run in a board transaction, which locks the session's row until it commits. That serialises
them per session, across any number of backend processes.

Presence (who is connected right now) is kept in memory: connections live in this process,
and none survive a restart.
"""
import secrets
from collections import Counter, defaultdict
from contextlib import asynccontextmanager
from datetime import timedelta

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from db import members, monster_catalog, sessions, tokens
from exceptions import DmTakenException, SessionExpiredException

DEFAULT_TTL_SECONDS = 24 * 60 * 60
# New sessions' board, in grid squares (5 ft each in D&D terms): about one room or clearing,
# small enough to see whole with readable tokens. Existing sessions keep their own size.
DEFAULT_BOARD_COLS = 20
DEFAULT_BOARD_ROWS = 15


def public_member(member: dict) -> dict:
    """What clients may see of a member: {id, role, name} (not their start_hp)."""
    return {"id": member["id"], "role": member["role"], "name": member["name"]}


def _member_from(row) -> dict:
    start_hp = ({"current": row.start_hp_current, "max": row.start_hp_max}
                if row.start_hp_max is not None else None)
    return {"id": row.id, "role": row.role, "name": row.name, "start_hp": start_hp}


def _token_from(row) -> dict:
    """A token as the handlers know it: {id, kind, monster | owner+name, x, y, zone, hp}."""
    token = {"id": row.id, "kind": row.kind}
    if row.kind == "monster":
        token["monster"] = row.monster
    else:
        token["owner"] = row.owner
        token["name"] = row.name
    hp = {"current": row.hp_current, "max": row.hp_max} if row.hp_max is not None else None
    return {**token, "x": row.x, "y": row.y, "zone": row.zone, "hp": hp}


class Board:
    """A session's tokens inside a board transaction (see SessionStore.board)."""

    def __init__(self, store: "SessionStore", conn: AsyncConnection, session_id: str):
        self._store = store
        self._conn = conn
        self._session_id = session_id

    async def list_tokens(self) -> list[dict]:
        return await self._store._list_tokens(self._conn, self._session_id)

    async def add_token(self, token: dict, x: float, y: float, zone: str = "board",
                        hp: dict | None = None) -> None:
        await self._conn.execute(insert(tokens).values(
            id=token["id"], session_id=self._session_id, kind=token["kind"],
            monster=token.get("monster"), owner=token.get("owner"), name=token.get("name"),
            x=x, y=y, zone=zone,
            hp_current=hp["current"] if hp else None, hp_max=hp["max"] if hp else None,
        ))

    async def move_token(self, token_id: str, x: float, y: float, zone: str = "board") -> bool:
        """Returns False if the token doesn't exist (e.g. it was just removed)."""
        result = await self._conn.execute(
            update(tokens).where(tokens.c.id == token_id, tokens.c.session_id == self._session_id)
            .values(x=x, y=y, zone=zone).returning(tokens.c.id))
        return result.first() is not None


class SessionStore:
    def __init__(self, engine: AsyncEngine, ttl_seconds: int = DEFAULT_TTL_SECONDS):
        self._engine = engine
        self._ttl = timedelta(seconds=ttl_seconds)
        # session_id -> {player_id: number of that player's open connections}
        self._presence: dict[str, Counter] = defaultdict(Counter)

    def _fresh(self):
        """Sessions that haven't expired."""
        return sessions.c.updated_at > func.now() - self._ttl

    async def _touch(self, conn: AsyncConnection, session_id: str) -> None:
        await conn.execute(update(sessions).where(sessions.c.id == session_id).values(updated_at=func.now()))

    async def _lock_session(self, conn: AsyncConnection, session_id: str) -> bool:
        """Lock the session's row until the transaction ends. False if it's gone or expired."""
        found = await conn.scalar(
            select(sessions.c.id).where(sessions.c.id == session_id, self._fresh()).with_for_update())
        return found is not None

    @asynccontextmanager
    async def board(self, session_id: str):
        """A transaction that holds the session's lock: no one else can change its board until
        it commits. Raises SessionExpiredException if the session is gone."""
        async with self._engine.begin() as conn:
            if not await self._lock_session(conn, session_id):
                raise SessionExpiredException()
            yield Board(self, conn, session_id)
            await self._touch(conn, session_id)

    # --- sessions -------------------------------------------------------------------------

    async def create_session(self, title: str, cols: int = DEFAULT_BOARD_COLS,
                             rows: int = DEFAULT_BOARD_ROWS) -> dict:
        async with self._engine.begin() as conn:
            while True:
                session_id = secrets.token_hex(4)
                # An (unlikely) id collision just retries with another id.
                created = await conn.scalar(
                    pg_insert(sessions).values(id=session_id, title=title, cols=cols, rows=rows)
                    .on_conflict_do_nothing().returning(sessions.c.id))
                if created:
                    return {"id": session_id, "title": title, "cols": cols, "rows": rows}

    async def get_session(self, session_id: str) -> dict | None:
        async with self._engine.connect() as conn:
            row = (await conn.execute(
                select(sessions.c.title, sessions.c.cols, sessions.c.rows)
                .where(sessions.c.id == session_id, self._fresh()))).first()
        if row is None:
            return None
        return {"id": session_id, "title": row.title, "cols": row.cols, "rows": row.rows}

    async def session_exists(self, session_id: str) -> bool:
        return await self.get_session(session_id) is not None

    async def delete_expired(self) -> int:
        """Remove sessions (and their members and tokens) that have expired. Returns how many."""
        async with self._engine.begin() as conn:
            result = await conn.execute(delete(sessions).where(~self._fresh()))
        return result.rowcount

    # --- members (who's the DM, who's playing whom) ----------------------------------------

    async def claim_role(self, session_id: str, player_id: str, role: str,
                         name: str | None = None, start_hp: dict | None = None) -> bool:
        """Add the player to the session's cast (players with their character's name and
        starting HP). Returns True if they just joined it, False if they already had a role
        (their earlier choice stands). Raises DmTakenException if they asked to be the DM and
        someone else is, or SessionExpiredException if the session has expired."""
        async with self._engine.begin() as conn:
            # The session's lock makes "is there a DM yet? -> become it" safe against a
            # simultaneous claim. (A unique index backs this up: one DM per session.)
            if not await self._lock_session(conn, session_id):
                raise SessionExpiredException()
            in_session = members.c.session_id == session_id
            if await conn.scalar(select(members.c.id).where(in_session, members.c.player_id == player_id)):
                return False
            if role == "dm" and await conn.scalar(select(members.c.id).where(in_session, members.c.role == "dm")):
                raise DmTakenException()
            await conn.execute(insert(members).values(
                id=secrets.token_hex(4), session_id=session_id, player_id=player_id, role=role, name=name,
                start_hp_current=start_hp["current"] if start_hp else None,
                start_hp_max=start_hp["max"] if start_hp else None,
            ))
            await self._touch(conn, session_id)
        return True

    async def get_member(self, session_id: str, player_id: str) -> dict | None:
        """The player's role in the session ({id, role, name, start_hp}), or None if they haven't
        chosen one. Send clients public_member(...) of it, not the whole record."""
        async with self._engine.connect() as conn:
            row = (await conn.execute(select(members).where(
                members.c.session_id == session_id, members.c.player_id == player_id))).first()
        return _member_from(row) if row else None

    async def roster(self, session_id: str) -> list[dict]:
        """Everyone who has chosen a role, with whether they're connected: the DM first, then
        players by name. Safe to send to clients (no player_ids)."""
        async with self._engine.connect() as conn:
            rows = (await conn.execute(select(members).where(members.c.session_id == session_id))).all()
        present = self._presence.get(session_id, {})
        entries = [{**public_member(_member_from(row)), "online": row.player_id in present} for row in rows]
        return sorted(entries, key=lambda e: (e["role"] != "dm", (e["name"] or "").lower()))

    # --- presence (in memory) -------------------------------------------------------------

    async def add_presence(self, session_id: str, player_id: str) -> int:
        """Record one more connection for the player and return the number of players present."""
        self._presence[session_id][player_id] += 1
        async with self._engine.begin() as conn:
            await self._touch(conn, session_id)  # joining counts as activity
        return len(self._presence[session_id])

    async def remove_presence(self, session_id: str, player_id: str) -> int:
        """Record one connection fewer for the player and return the number of players present."""
        present = self._presence.get(session_id)
        if present is not None:
            present[player_id] -= 1
            if present[player_id] <= 0:
                del present[player_id]
            if not present:
                del self._presence[session_id]
        async with self._engine.begin() as conn:
            await self._touch(conn, session_id)
        return len(self._presence.get(session_id, {}))

    async def player_count(self, session_id: str) -> int:
        return len(self._presence.get(session_id, {}))

    # --- tokens ---------------------------------------------------------------------------

    @staticmethod
    def new_token_id() -> str:
        return secrets.token_hex(6)

    async def _list_tokens(self, conn: AsyncConnection, session_id: str) -> list[dict]:
        rows = (await conn.execute(
            select(tokens).where(tokens.c.session_id == session_id).order_by(tokens.c.seq))).all()
        return [_token_from(row) for row in rows]

    async def list_tokens(self, session_id: str) -> list[dict]:
        """Every token with its position and HP ({current, max}, or None if it has none). This is
        the full picture: redact monster HP before sending it to players (see handlers.py)."""
        async with self._engine.connect() as conn:
            return await self._list_tokens(conn, session_id)

    async def add_token(self, session_id: str, token: dict, x: float, y: float,
                        zone: str = "board", hp: dict | None = None) -> None:
        """Add a token without checking the board (handlers check it inside board())."""
        async with self.board(session_id) as board:
            await board.add_token(token, x, y, zone, hp)

    async def move_token(self, session_id: str, token_id: str, x: float, y: float,
                         zone: str = "board") -> bool:
        async with self.board(session_id) as board:
            return await board.move_token(token_id, x, y, zone)

    async def remove_token(self, session_id: str, token_id: str) -> bool:
        """Returns True if the token existed and was removed (its HP goes with it)."""
        async with self._engine.begin() as conn:
            result = await conn.execute(
                delete(tokens).where(tokens.c.id == token_id, tokens.c.session_id == session_id))
            await self._touch(conn, session_id)
        return result.rowcount > 0

    # --- hit points -----------------------------------------------------------------------

    async def change_hp(self, session_id: str, token_id: str, delta: int) -> dict | None:
        """Add `delta` to the token's current HP, kept between 0 and its max, in one statement
        (so simultaneous changes all count). Returns the new {current, max}, or None if the
        token has no HP (none set yet, or it was removed)."""
        async with self._engine.begin() as conn:
            row = (await conn.execute(
                update(tokens)
                .where(tokens.c.id == token_id, tokens.c.session_id == session_id, tokens.c.hp_max.is_not(None))
                .values(hp_current=func.least(tokens.c.hp_max, func.greatest(0, tokens.c.hp_current + delta)))
                .returning(tokens.c.hp_current, tokens.c.hp_max))).first()
            await self._touch(conn, session_id)
        return {"current": row.hp_current, "max": row.hp_max} if row else None

    async def set_hp(self, session_id: str, token_id: str, current: int, max_hp: int) -> bool:
        """Set the token's HP. Returns False if the token doesn't exist."""
        async with self._engine.begin() as conn:
            result = await conn.execute(
                update(tokens).where(tokens.c.id == token_id, tokens.c.session_id == session_id)
                .values(hp_current=current, hp_max=max_hp).returning(tokens.c.id))
            changed = result.first() is not None
            await self._touch(conn, session_id)
        return changed


class CatalogCache:
    """A small key -> JSON cache in Postgres, used for the monster catalog."""

    def __init__(self, engine: AsyncEngine):
        self._engine = engine

    async def get(self, key: str, max_age_seconds: int):
        """The cached value, or None if there's none younger than `max_age_seconds`."""
        async with self._engine.connect() as conn:
            return await conn.scalar(select(monster_catalog.c.data).where(
                monster_catalog.c.key == key,
                monster_catalog.c.fetched_at > func.now() - timedelta(seconds=max_age_seconds)))

    async def set(self, key: str, value) -> None:
        async with self._engine.begin() as conn:
            statement = pg_insert(monster_catalog).values(key=key, data=value)
            await conn.execute(statement.on_conflict_do_update(
                index_elements=[monster_catalog.c.key],
                set_={"data": statement.excluded.data, "fetched_at": func.now()}))
