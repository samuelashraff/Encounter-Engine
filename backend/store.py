"""All database access for sessions and tokens (PostgreSQL; the schema is in db.py).

Sessions are never deleted when they empty. One that belongs to an account (every session
created since accounts arrived) is kept until its owner deletes it. One without an owner (from
before accounts, or whose owner's account is gone) expires after `ttl_seconds` without activity:
every change and visit bumps the session's updated_at, an expired session is treated as gone
straight away, and delete_expired() (run periodically by main.py) removes its rows.

Changes that depend on the board as it stands ("is that space free? -> put the token there")
run in a board transaction, which locks the session's row until it commits. That serialises
them per session, across any number of backend processes.

Presence (who is connected right now) is kept in memory: connections live in this process,
and none survive a restart.

Accounts and logins are in AccountStore, and DMs' saved encounters in EncounterStore, at the end.
"""
import secrets
import uuid
from collections import Counter, defaultdict
from contextlib import asynccontextmanager
from datetime import timedelta

from sqlalchemy import case, delete, func, insert, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from auth import LOGIN_DAYS, new_login_token, token_hash
from db import auth_sessions, combats, encounters, members, monster_catalog, sessions, tokens, users
from exceptions import (DmTakenException, EmailTakenException, NotSessionOwnerException,
                        SessionExpiredException, SessionNotFoundException)

DEFAULT_TTL_SECONDS = 24 * 60 * 60
# New sessions' board, in grid squares (5 ft each in D&D terms): about one room or clearing,
# small enough to see whole with readable tokens. Existing sessions keep their own size.
DEFAULT_BOARD_COLS = 20
DEFAULT_BOARD_ROWS = 15


def new_id() -> str:
    """A fresh id for any row: a random UUID (see db.py)."""
    return str(uuid.uuid4())


def public_session(session: dict) -> dict:
    """What clients see of a session: {code, title, cols, rows}. They know a session only by its
    code; its id (a UUID) stays on the server."""
    return {"code": session["code"], "title": session["title"], "cols": session["cols"], "rows": session["rows"]}


def public_member(member: dict) -> dict:
    """What clients may see of a member: {id, role, name} (not their start_hp)."""
    return {"id": member["id"], "role": member["role"], "name": member["name"]}


def _member_from(row) -> dict:
    start_hp = ({"current": row.start_hp_current, "max": row.start_hp_max}
                if row.start_hp_max is not None else None)
    return {"id": row.id, "role": row.role, "name": row.name, "start_hp": start_hp}


def _token_from(row) -> dict:
    """A token as the handlers know it: {id, kind, monster+number | owner+name, x, y, zone, hp}.
    (Its initiative belongs to the combat: see Board.ranked.)"""
    token = {"id": row.id, "kind": row.kind}
    if row.kind == "monster":
        token["monster"] = row.monster
        token["number"] = row.number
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
            monster=token.get("monster"), number=token.get("number"), owner=token.get("owner"),
            name=token.get("name"), x=x, y=y, zone=zone,
            hp_current=hp["current"] if hp else None, hp_max=hp["max"] if hp else None,
        ))

    async def move_token(self, token_id: str, x: float, y: float, zone: str = "board") -> bool:
        """Returns False if the token doesn't exist (e.g. it was just removed)."""
        result = await self._conn.execute(
            update(tokens).where(tokens.c.id == token_id, tokens.c.session_id == self._session_id)
            .values(x=x, y=y, zone=zone).returning(tokens.c.id))
        return result.first() is not None

    async def remove_token(self, token_id: str) -> bool:
        """Returns True if the token existed and was removed (its HP goes with it)."""
        result = await self._conn.execute(
            delete(tokens).where(tokens.c.id == token_id, tokens.c.session_id == self._session_id))
        return result.rowcount > 0

    async def remove_monsters(self) -> list[str]:
        """Remove every monster (players' tokens stay). Returns the removed tokens' ids."""
        result = await self._conn.execute(
            delete(tokens).where(tokens.c.session_id == self._session_id, tokens.c.kind == "monster")
            .returning(tokens.c.id))
        return [row.id for row in result]

    # --- combat (see combat.py) -------------------------------------------------------------

    async def combat(self) -> dict | None:
        return await self._store._combat(self._conn, self._session_id)

    async def ranked(self) -> list[tuple[str, int]]:
        return await self._store._ranked(self._conn, self._session_id)

    async def start_combat(self) -> None:
        """Start rolling initiative, from scratch."""
        await self._clear_initiatives()
        await self._conn.execute(insert(combats).values(id=new_id(), session_id=self._session_id, phase="rolling"))

    async def update_combat(self, **values) -> None:
        """Change the combat's phase, round and/or turn_token_id."""
        await self._conn.execute(update(combats).where(combats.c.session_id == self._session_id).values(**values))

    async def end_combat(self) -> None:
        await self._conn.execute(delete(combats).where(combats.c.session_id == self._session_id))
        await self._clear_initiatives()

    async def set_initiative(self, token_id: str, initiative: int | None) -> bool:
        """Set (or, with None, clear) a token's initiative; any tie-break order for it starts
        over. Returns False if there's no such token."""
        result = await self._conn.execute(
            update(tokens).where(tokens.c.id == token_id, tokens.c.session_id == self._session_id)
            .values(initiative=initiative, initiative_tiebreak=0).returning(tokens.c.id))
        return result.first() is not None

    async def set_tiebreaks(self, tiebreaks: dict[str, int]) -> None:
        """The DM's order among tied tokens: {token_id: tie-break}, higher goes first."""
        for token_id, tiebreak in tiebreaks.items():
            await self._conn.execute(
                update(tokens).where(tokens.c.id == token_id, tokens.c.session_id == self._session_id)
                .values(initiative_tiebreak=tiebreak))

    async def _clear_initiatives(self) -> None:
        await self._conn.execute(
            update(tokens).where(tokens.c.session_id == self._session_id)
            .values(initiative=None, initiative_tiebreak=0))


class SessionStore:
    def __init__(self, engine: AsyncEngine, ttl_seconds: int = DEFAULT_TTL_SECONDS):
        self._engine = engine
        self._ttl = timedelta(seconds=ttl_seconds)
        # session_id -> {player_id: number of that browser's open connections}, and the same per
        # logged-in account (so a DM on another device shows as online).
        self._presence: dict[str, Counter] = defaultdict(Counter)
        self._presence_by_user: dict[str, Counter] = defaultdict(Counter)

    def _fresh(self):
        """Sessions that haven't expired: those with an owner never do."""
        return or_(sessions.c.owner_user_id.is_not(None), sessions.c.updated_at > func.now() - self._ttl)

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

    _session_columns = (sessions.c.id, sessions.c.code, sessions.c.title, sessions.c.cols, sessions.c.rows)

    @staticmethod
    def _session_from(row) -> dict:
        """{id, code, title, cols, rows}. Send clients public_session(...) of it."""
        return {"id": row.id, "code": row.code, "title": row.title, "cols": row.cols, "rows": row.rows}

    async def create_session(self, title: str, cols: int = DEFAULT_BOARD_COLS,
                             rows: int = DEFAULT_BOARD_ROWS, owner_user_id: str | None = None) -> dict:
        async with self._engine.begin() as conn:
            while True:
                # An (unlikely) clash with another session's code just retries with another.
                row = (await conn.execute(
                    pg_insert(sessions).values(id=new_id(), code=secrets.token_hex(4), title=title,
                                               cols=cols, rows=rows, owner_user_id=owner_user_id)
                    .on_conflict_do_nothing(constraint="uq_sessions_code")
                    .returning(*self._session_columns))).first()
                if row is not None:
                    return self._session_from(row)

    async def get_session(self, session_id: str) -> dict | None:
        """The session with this id, or None if it's gone (or expired)."""
        return await self._session_where(sessions.c.id == session_id)

    async def find_session(self, code: str) -> dict | None:
        """The session players join with this code, or None if there's none (or it expired)."""
        return await self._session_where(sessions.c.code == code)

    async def _session_where(self, condition) -> dict | None:
        async with self._engine.connect() as conn:
            row = (await conn.execute(select(*self._session_columns).where(condition, self._fresh()))).first()
        return self._session_from(row) if row else None

    async def owned_sessions(self, user_id: str, limit: int = 100) -> list[dict]:
        """The sessions this account created, most recently active first: {code, title,
        created_at, updated_at, online}, where online is how many people are in it right now."""
        async with self._engine.connect() as conn:
            rows = (await conn.execute(
                select(sessions.c.id, sessions.c.code, sessions.c.title, sessions.c.created_at, sessions.c.updated_at)
                .where(sessions.c.owner_user_id == user_id)
                .order_by(sessions.c.updated_at.desc(), sessions.c.code).limit(limit))).all()
        return [{"code": row.code, "title": row.title, "created_at": row.created_at.isoformat(),
                 "updated_at": row.updated_at.isoformat(), "online": len(self._presence.get(row.id, {}))}
                for row in rows]

    async def delete_session(self, code: str, user_id: str) -> str:
        """Delete a session for good, with its members and tokens, and return its id. Only its
        owner may: raises NotSessionOwnerException for anyone else, SessionNotFoundException if
        there's no such session."""
        async with self._engine.begin() as conn:
            row = (await conn.execute(
                select(sessions.c.id, sessions.c.owner_user_id).where(sessions.c.code == code, self._fresh())
                .with_for_update())).first()
            if row is None:
                raise SessionNotFoundException()
            if row.owner_user_id != user_id:
                raise NotSessionOwnerException()
            await conn.execute(delete(sessions).where(sessions.c.id == row.id))
        return row.id

    async def delete_expired(self) -> int:
        """Remove sessions (and their members and tokens) that have expired. Returns how many."""
        async with self._engine.begin() as conn:
            result = await conn.execute(delete(sessions).where(~self._fresh()))
        return result.rowcount

    # --- members (who's the DM, who's playing whom) ----------------------------------------

    def _member_of(self, session_id: str, player_id: str, user_id: str | None):
        """The member for this browser or account: their account's if logged in (so it follows
        them to other devices), otherwise this browser's."""
        mine = members.c.player_id == player_id
        if user_id is not None:
            mine = or_(members.c.user_id == user_id, mine)
        query = select(members).where(members.c.session_id == session_id, mine)
        if user_id is not None:
            query = query.order_by(case((members.c.user_id == user_id, 0), else_=1))
        return query.limit(1)

    async def claim_role(self, session_id: str, player_id: str, role: str,
                         name: str | None = None, start_hp: dict | None = None,
                         user_id: str | None = None) -> bool:
        """Add the player to the session's cast (players with their character's name and
        starting HP). Returns True if they just joined it, False if they already had a role
        (their earlier choice stands). Raises DmTakenException if they asked to be the DM and
        someone else is, or SessionExpiredException if the session has expired."""
        async with self._engine.begin() as conn:
            # The session's lock makes "is there a DM yet? -> become it" safe against a
            # simultaneous claim. (A unique index backs this up: one DM per session.)
            if not await self._lock_session(conn, session_id):
                raise SessionExpiredException()
            if (await conn.execute(self._member_of(session_id, player_id, user_id))).first():
                return False
            in_session = members.c.session_id == session_id
            if role == "dm" and await conn.scalar(select(members.c.id).where(in_session, members.c.role == "dm")):
                raise DmTakenException()
            await conn.execute(insert(members).values(
                id=new_id(), session_id=session_id, player_id=player_id, user_id=user_id,
                role=role, name=name,
                start_hp_current=start_hp["current"] if start_hp else None,
                start_hp_max=start_hp["max"] if start_hp else None,
            ))
            await self._touch(conn, session_id)
        return True

    async def get_member(self, session_id: str, player_id: str, user_id: str | None = None) -> dict | None:
        """The role this browser (or, if logged in, account) has in the session ({id, role,
        name, start_hp}), or None if they haven't chosen one. Send clients public_member(...)
        of it, not the whole record."""
        async with self._engine.connect() as conn:
            row = (await conn.execute(self._member_of(session_id, player_id, user_id))).first()
        return _member_from(row) if row else None

    async def roster(self, session_id: str) -> list[dict]:
        """Everyone who has chosen a role, with whether they're connected: the DM first, then
        players by name. Safe to send to clients (no player_ids)."""
        async with self._engine.connect() as conn:
            rows = (await conn.execute(select(members).where(members.c.session_id == session_id))).all()
        present = self._presence.get(session_id, {})
        present_users = self._presence_by_user.get(session_id, {})
        entries = [{**public_member(_member_from(row)),
                    "online": row.player_id in present or (row.user_id is not None and row.user_id in present_users)}
                   for row in rows]
        return sorted(entries, key=lambda e: (e["role"] != "dm", (e["name"] or "").lower()))

    # --- presence (in memory) -------------------------------------------------------------

    async def add_presence(self, session_id: str, player_id: str, user_id: str | None = None) -> int:
        """Record one more connection for the player and return the number of players present."""
        self._presence[session_id][player_id] += 1
        if user_id is not None:
            self._presence_by_user[session_id][user_id] += 1
        async with self._engine.begin() as conn:
            await self._touch(conn, session_id)  # joining counts as activity
        return len(self._presence[session_id])

    async def remove_presence(self, session_id: str, player_id: str, user_id: str | None = None) -> int:
        """Record one connection fewer for the player and return the number of players present."""
        for counts, key in ((self._presence, player_id), (self._presence_by_user, user_id)):
            present = counts.get(session_id)
            if key is None or present is None:
                continue
            present[key] -= 1
            if present[key] <= 0:
                del present[key]
            if not present:
                del counts[session_id]
        async with self._engine.begin() as conn:
            await self._touch(conn, session_id)
        return len(self._presence.get(session_id, {}))

    async def player_count(self, session_id: str) -> int:
        return len(self._presence.get(session_id, {}))

    # --- tokens ---------------------------------------------------------------------------

    @staticmethod
    def new_token_id() -> str:
        return new_id()

    async def _list_tokens(self, conn: AsyncConnection, session_id: str) -> list[dict]:
        rows = (await conn.execute(
            select(tokens).where(tokens.c.session_id == session_id).order_by(tokens.c.seq))).all()
        return [_token_from(row) for row in rows]

    async def _combat(self, conn: AsyncConnection, session_id: str) -> dict | None:
        """The session's combat: {phase, round, turn} (turn: whose, a token id or None), or
        None if there's no combat."""
        row = (await conn.execute(
            select(combats.c.phase, combats.c.round, combats.c.turn_token_id)
            .where(combats.c.session_id == session_id))).first()
        return {"phase": row.phase, "round": row.round, "turn": row.turn_token_id} if row else None

    async def _ranked(self, conn: AsyncConnection, session_id: str) -> list[tuple[str, int]]:
        """(token id, initiative) for every token that has an initiative, in turn order (see
        combat.py)."""
        rows = (await conn.execute(
            select(tokens.c.id, tokens.c.initiative)
            .where(tokens.c.session_id == session_id, tokens.c.initiative.is_not(None))
            .order_by(tokens.c.initiative.desc(), tokens.c.initiative_tiebreak.desc(), tokens.c.seq))).all()
        return [(row.id, row.initiative) for row in rows]

    async def combat_view(self, session_id: str) -> tuple[dict | None, list[tuple[str, int]], list[dict]]:
        """The combat (or None), the ranked initiatives and the tokens, read together."""
        async with self._engine.connect() as conn:
            return (await self._combat(conn, session_id), await self._ranked(conn, session_id),
                    await self._list_tokens(conn, session_id))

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


def _public_user(row) -> dict:
    return {"id": row.id, "email": row.email, "display_name": row.display_name}


class AccountStore:
    """Accounts (users) and logged-in browsers (auth_sessions)."""

    def __init__(self, engine: AsyncEngine, login_days: int = LOGIN_DAYS):
        self._engine = engine
        self._login_length = timedelta(days=login_days)

    async def create_user(self, email: str, display_name: str, password_hash: str | None) -> dict:
        """A new account. Raises EmailTakenException if the email already has one."""
        async with self._engine.begin() as conn:
            row = (await conn.execute(
                pg_insert(users).values(id=new_id(), email=email.lower(), display_name=display_name,
                                        password_hash=password_hash)
                .on_conflict_do_nothing(constraint="uq_users_email")
                .returning(users))).first()
        if row is None:
            raise EmailTakenException()
        return _public_user(row)

    async def find_by_email(self, email: str) -> dict | None:
        """The account for an email, with its password hash (for logging in), or None."""
        async with self._engine.connect() as conn:
            row = (await conn.execute(select(users).where(users.c.email == email.lower()))).first()
        return {**_public_user(row), "password_hash": row.password_hash} if row else None

    async def set_password_hash(self, user_id: str, password_hash: str) -> None:
        async with self._engine.begin() as conn:
            await conn.execute(update(users).where(users.c.id == user_id).values(password_hash=password_hash))

    async def create_login(self, user_id: str) -> str:
        """Log a browser in: returns the token for its cookie (only its hash is stored)."""
        token = new_login_token()
        async with self._engine.begin() as conn:
            await conn.execute(insert(auth_sessions).values(
                id=new_id(), token_hash=token_hash(token), user_id=user_id,
                expires_at=func.now() + self._login_length))
        return token

    async def user_for_login(self, token: str) -> tuple[dict, bool] | None:
        """The account a login token belongs to, or None if it's unknown or has expired. Also
        says whether the login was just renewed (then the cookie should be renewed too):
        it's extended to the full length again, at most once a day, while it's used."""
        async with self._engine.begin() as conn:
            row = (await conn.execute(
                select(users, auth_sessions.c.expires_at)
                .join(auth_sessions, auth_sessions.c.user_id == users.c.id)
                .where(auth_sessions.c.token_hash == token_hash(token), auth_sessions.c.expires_at > func.now()))).first()
            if row is None:
                return None
            renewed = (await conn.execute(
                update(auth_sessions)
                .where(auth_sessions.c.token_hash == token_hash(token),
                       auth_sessions.c.expires_at < func.now() + self._login_length - timedelta(days=1))
                .values(expires_at=func.now() + self._login_length)
                .returning(auth_sessions.c.id))).first() is not None
        return _public_user(row), renewed

    async def delete_login(self, token: str) -> None:
        async with self._engine.begin() as conn:
            await conn.execute(delete(auth_sessions).where(auth_sessions.c.token_hash == token_hash(token)))

    async def delete_expired_logins(self) -> int:
        async with self._engine.begin() as conn:
            result = await conn.execute(delete(auth_sessions).where(auth_sessions.c.expires_at <= func.now()))
        return result.rowcount


class EncounterStore:
    """DMs' saved encounters: the monsters on a board (what each is, where it stands and its max
    HP), kept in the DM's account to load onto any session later. Names are unique per account:
    saving under a name you've used replaces that encounter."""

    def __init__(self, engine: AsyncEngine):
        self._engine = engine

    _summary = (encounters.c.id, encounters.c.name, encounters.c.updated_at,
                func.jsonb_array_length(encounters.c.monsters).label("monster_count"))

    @staticmethod
    def _summary_from(row) -> dict:
        return {"id": row.id, "name": row.name, "monster_count": row.monster_count,
                "updated_at": row.updated_at.isoformat()}

    async def save(self, user_id: str, name: str, monsters: list[dict]) -> tuple[dict, bool]:
        """Returns the encounter's summary, and whether it replaced one with the same name."""
        encounter_id = new_id()
        async with self._engine.begin() as conn:
            row = (await conn.execute(
                pg_insert(encounters).values(id=encounter_id, user_id=user_id, name=name, monsters=monsters)
                .on_conflict_do_update(constraint="uq_encounters_user_id_name",
                                       set_={"monsters": monsters, "updated_at": func.now()})
                .returning(*self._summary))).first()
        return self._summary_from(row), row.id != encounter_id

    async def list_for(self, user_id: str) -> list[dict]:
        """This account's encounters, most recently saved first: {id, name, monster_count, updated_at}."""
        async with self._engine.connect() as conn:
            rows = (await conn.execute(
                select(*self._summary).where(encounters.c.user_id == user_id)
                .order_by(encounters.c.updated_at.desc(), encounters.c.name))).all()
        return [self._summary_from(row) for row in rows]

    async def get(self, user_id: str, encounter_id: str) -> dict | None:
        """One of this account's encounters with its monsters, or None (not theirs, or gone)."""
        async with self._engine.connect() as conn:
            row = (await conn.execute(
                select(encounters.c.id, encounters.c.name, encounters.c.monsters)
                .where(encounters.c.id == encounter_id, encounters.c.user_id == user_id))).first()
        return {"id": row.id, "name": row.name, "monsters": row.monsters} if row else None

    async def delete(self, user_id: str, encounter_id: str) -> bool:
        async with self._engine.begin() as conn:
            result = await conn.execute(
                delete(encounters).where(encounters.c.id == encounter_id, encounters.c.user_id == user_id))
        return result.rowcount > 0
