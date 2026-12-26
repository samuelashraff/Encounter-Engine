"""All Redis access for sessions and tokens.

Keys per session:
    session:{id}            hash   title, cols, rows (board size in grid squares), and dm (the
                                   player_id of its DM, once someone has taken that role)
    session:{id}:members    hash   player_id -> JSON {id, role, name, start_hp}: everyone who
                                   has chosen a role. `id` is a public id for the players list;
                                   player_ids are never sent to other clients (knowing one lets
                                   you act as that player). start_hp ({current, max}) is the HP a
                                   player joined with, for (re)creating their token
    session:{id}:presence   hash   player_id -> number of that player's open connections
    session:{id}:tokens     hash   token_id -> JSON {id, kind: "monster", monster} or
                                   {id, kind: "player", owner (a member's public id), name}
    session:{id}:positions  hash   token_id -> JSON {x, y, zone} (zone: see board.py; positions
                                   saved before zones existed have none and are on the board)
    session:{id}:hp         hash   "{token_id}:current" and "{token_id}:max" -> hit points, kept
                                   as plain numbers so a change can be applied atomically.
                                   Tokens from before HP existed have none

Every write is a single atomic Redis operation (MULTI or a Lua script), so concurrent events
can't overwrite each other. Every write also resets the expiry of all of the session's keys:
sessions are never deleted when they empty, they expire after `ttl_seconds` without activity.
"""
import json
import secrets

from exceptions import DmTakenException, SessionExpiredException

DEFAULT_TTL_SECONDS = 24 * 60 * 60
# New sessions' board, in grid squares (5 ft each in D&D terms): about one room or clearing,
# small enough to see whole with readable tokens. Existing sessions keep their own size.
DEFAULT_BOARD_COLS = 20
DEFAULT_BOARD_ROWS = 15

# KEYS: session. ARGV: title, cols, rows, ttl. Fails if the (randomly chosen) id is taken.
CREATE_SESSION_LUA = """
if redis.call('EXISTS', KEYS[1]) == 1 then
    return 0
end
redis.call('HSET', KEYS[1], 'title', ARGV[1], 'cols', ARGV[2], 'rows', ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[4])
return 1
"""

# KEYS: tokens, positions, then every session key. ARGV: token_id, position JSON, ttl.
# Move only if the token still exists, so a move can't resurrect a token removed a moment ago.
MOVE_TOKEN_LUA = """
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 0 then
    return 0
end
redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
for i = 3, #KEYS do redis.call('EXPIRE', KEYS[i], ARGV[3]) end
return 1
"""

# KEYS: session, members, then every session key. ARGV: player_id, member JSON, role, ttl.
# Join the cast. Atomic, so two people choosing DM at once can't both get it.
# Returns 1 (joined), 0 (already a member: keep their earlier choice), -1 (the DM role is
# taken) or -2 (the session has expired); claim_role turns the last two into errors.
CLAIM_ROLE_LUA = """
if redis.call('EXISTS', KEYS[1]) == 0 then
    return -2
end
if redis.call('HEXISTS', KEYS[2], ARGV[1]) == 1 then
    return 0
end
if ARGV[3] == 'dm' and redis.call('HSETNX', KEYS[1], 'dm', ARGV[1]) == 0 then
    return -1
end
redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
for i = 3, #KEYS do redis.call('EXPIRE', KEYS[i], ARGV[4]) end
return 1
"""

# KEYS: presence, then every session key. ARGV: player_id, ttl.
# One of the player's connections left; they're gone once their last connection is.
REMOVE_PRESENCE_LUA = """
if redis.call('HINCRBY', KEYS[1], ARGV[1], -1) <= 0 then
    redis.call('HDEL', KEYS[1], ARGV[1])
end
for i = 2, #KEYS do redis.call('EXPIRE', KEYS[i], ARGV[2]) end
return redis.call('HLEN', KEYS[1])
"""


# KEYS: hp, then every session key. ARGV: token_id, delta, ttl.
# Damage or heal: add delta to current HP, kept between 0 and max. Returns {current, max}, or
# nothing if the token has no HP (it has none yet, or it was removed).
CHANGE_HP_LUA = """
local max = redis.call('HGET', KEYS[1], ARGV[1] .. ':max')
if not max then
    return nil
end
max = tonumber(max)
local current = tonumber(redis.call('HGET', KEYS[1], ARGV[1] .. ':current')) + tonumber(ARGV[2])
current = math.max(0, math.min(max, current))
redis.call('HSET', KEYS[1], ARGV[1] .. ':current', current)
for i = 2, #KEYS do redis.call('EXPIRE', KEYS[i], ARGV[3]) end
return {current, max}
"""

# KEYS: tokens, hp, then every session key. ARGV: token_id, current, max, ttl.
# Set HP outright, but only if the token still exists (so a removed token's HP isn't revived).
SET_HP_LUA = """
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 0 then
    return 0
end
redis.call('HSET', KEYS[2], ARGV[1] .. ':current', ARGV[2], ARGV[1] .. ':max', ARGV[3])
for i = 3, #KEYS do redis.call('EXPIRE', KEYS[i], ARGV[4]) end
return 1
"""


def public_member(member: dict) -> dict:
    """What clients may see of a member: {id, role, name} (not their start_hp)."""
    return {"id": member["id"], "role": member["role"], "name": member["name"]}


def _session_key(session_id: str) -> str:
    return f"session:{session_id}"


def _members_key(session_id: str) -> str:
    return f"session:{session_id}:members"


def _presence_key(session_id: str) -> str:
    return f"session:{session_id}:presence"


def _tokens_key(session_id: str) -> str:
    return f"session:{session_id}:tokens"


def _positions_key(session_id: str) -> str:
    return f"session:{session_id}:positions"


def _hp_key(session_id: str) -> str:
    return f"session:{session_id}:hp"


def _hp_from(hp_fields: dict, token_id: str) -> dict | None:
    """A token's {current, max} from the session's hp hash, or None if it has none."""
    current, max_hp = hp_fields.get(f"{token_id}:current"), hp_fields.get(f"{token_id}:max")
    if current is None or max_hp is None:
        return None
    return {"current": int(current), "max": int(max_hp)}


def _all_keys(session_id: str) -> list[str]:
    return [_session_key(session_id), _members_key(session_id), _presence_key(session_id),
            _tokens_key(session_id), _positions_key(session_id), _hp_key(session_id)]


class SessionStore:
    def __init__(self, redis, ttl_seconds: int = DEFAULT_TTL_SECONDS):
        self._redis = redis
        self._ttl = ttl_seconds
        self._create_session = redis.register_script(CREATE_SESSION_LUA)
        self._move_token = redis.register_script(MOVE_TOKEN_LUA)
        self._remove_presence = redis.register_script(REMOVE_PRESENCE_LUA)
        self._claim_role = redis.register_script(CLAIM_ROLE_LUA)
        self._change_hp = redis.register_script(CHANGE_HP_LUA)
        self._set_hp = redis.register_script(SET_HP_LUA)

    def _refresh_expiry(self, pipe, session_id: str) -> None:
        """Queue an EXPIRE for every key of the session (a no-op for keys that don't exist)."""
        for key in _all_keys(session_id):
            pipe.expire(key, self._ttl)

    # --- sessions -------------------------------------------------------------------------

    async def create_session(self, title: str, cols: int = DEFAULT_BOARD_COLS,
                             rows: int = DEFAULT_BOARD_ROWS) -> dict:
        while True:
            session_id = secrets.token_hex(4)
            # An (unlikely) id collision just retries with another id.
            if await self._create_session(keys=[_session_key(session_id)],
                                          args=[title, cols, rows, self._ttl]):
                return {"id": session_id, "title": title, "cols": cols, "rows": rows}

    async def get_session(self, session_id: str) -> dict | None:
        fields = await self._redis.hgetall(_session_key(session_id))
        if "title" not in fields:
            return None
        return {
            "id": session_id,
            "title": fields["title"],
            # Sessions created before boards had a size get the default one.
            "cols": int(fields.get("cols", DEFAULT_BOARD_COLS)),
            "rows": int(fields.get("rows", DEFAULT_BOARD_ROWS)),
        }

    async def session_exists(self, session_id: str) -> bool:
        return bool(await self._redis.exists(_session_key(session_id)))

    # --- members (who's the DM, who's playing whom) ----------------------------------------

    async def claim_role(self, session_id: str, player_id: str, role: str,
                         name: str | None = None, start_hp: dict | None = None) -> bool:
        """Add the player to the session's cast (players with their character's name and
        starting HP). Returns True if they just joined it, False if they already had a role
        (their earlier choice stands). Raises DmTakenException if they asked to be the DM and
        someone else is, or SessionExpiredException if the session has expired."""
        member = {"id": secrets.token_hex(4), "role": role, "name": name, "start_hp": start_hp}
        keys = [_session_key(session_id), _members_key(session_id), *_all_keys(session_id)]
        result = await self._claim_role(keys=keys, args=[player_id, json.dumps(member), role, self._ttl])
        if result == -1:
            raise DmTakenException()
        if result == -2:
            raise SessionExpiredException()
        return result == 1

    async def get_member(self, session_id: str, player_id: str) -> dict | None:
        """The player's role in the session ({id, role, name, start_hp}), or None if they haven't
        chosen one. Send clients public_member(...) of it, not the whole record."""
        member = await self._redis.hget(_members_key(session_id), player_id)
        return json.loads(member) if member else None

    async def roster(self, session_id: str) -> list[dict]:
        """Everyone who has chosen a role, with whether they're connected: the DM first, then
        players by name. Safe to send to clients (no player_ids)."""
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.hgetall(_members_key(session_id))
            pipe.hgetall(_presence_key(session_id))
            members, presence = await pipe.execute()
        entries = [{**public_member(json.loads(member)), "online": player_id in presence}
                   for player_id, member in members.items()]
        return sorted(entries, key=lambda e: (e["role"] != "dm", (e["name"] or "").lower()))

    # --- presence -------------------------------------------------------------------------

    async def add_presence(self, session_id: str, player_id: str) -> int:
        """Record one more connection for the player and return the number of players present."""
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.hincrby(_presence_key(session_id), player_id, 1)
            self._refresh_expiry(pipe, session_id)
            pipe.hlen(_presence_key(session_id))
            results = await pipe.execute()
        return results[-1]

    async def remove_presence(self, session_id: str, player_id: str) -> int:
        """Record one connection fewer for the player and return the number of players present."""
        keys = [_presence_key(session_id), *_all_keys(session_id)]
        return await self._remove_presence(keys=keys, args=[player_id, self._ttl])

    async def player_count(self, session_id: str) -> int:
        return await self._redis.hlen(_presence_key(session_id))

    async def clear_presence(self) -> int:
        """Forget every recorded connection. Run at startup, when no sockets can be connected.

        Assumes a single backend process; with several, each would need its own presence records.
        """
        keys = [key async for key in self._redis.scan_iter(match="session:*:presence")]
        if keys:
            await self._redis.delete(*keys)
        return len(keys)

    # --- tokens ---------------------------------------------------------------------------

    @staticmethod
    def new_token_id() -> str:
        return secrets.token_hex(6)

    async def list_tokens(self, session_id: str) -> list[dict]:
        """Every token with its position and HP ({current, max}, or None if it has none). This is
        the full picture: redact monster HP before sending it to players (see handlers.py)."""
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.hgetall(_tokens_key(session_id))
            pipe.hgetall(_positions_key(session_id))
            pipe.hgetall(_hp_key(session_id))
            tokens, positions, hp_fields = await pipe.execute()
        result = []
        for token_id, token_json in tokens.items():
            position = positions.get(token_id)
            if position is not None:
                result.append({"zone": "board", **json.loads(token_json), **json.loads(position),
                               "hp": _hp_from(hp_fields, token_id)})
        return result

    async def add_token(self, session_id: str, token: dict, x: float, y: float,
                        zone: str = "board", hp: dict | None = None) -> None:
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.hset(_tokens_key(session_id), token["id"], json.dumps(token))
            pipe.hset(_positions_key(session_id), token["id"],
                      json.dumps({"x": x, "y": y, "zone": zone}))
            if hp is not None:
                pipe.hset(_hp_key(session_id), mapping={f"{token['id']}:current": hp["current"],
                                                        f"{token['id']}:max": hp["max"]})
            self._refresh_expiry(pipe, session_id)
            await pipe.execute()

    async def move_token(self, session_id: str, token_id: str, x: float, y: float,
                         zone: str = "board") -> bool:
        """Returns False if the token doesn't exist (e.g. it was just removed)."""
        keys = [_tokens_key(session_id), _positions_key(session_id), *_all_keys(session_id)]
        position = json.dumps({"x": x, "y": y, "zone": zone})
        moved = await self._move_token(keys=keys, args=[token_id, position, self._ttl])
        return bool(moved)

    async def remove_token(self, session_id: str, token_id: str) -> bool:
        """Returns True if the token existed and was removed."""
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.hdel(_tokens_key(session_id), token_id)
            pipe.hdel(_positions_key(session_id), token_id)
            pipe.hdel(_hp_key(session_id), f"{token_id}:current", f"{token_id}:max")
            self._refresh_expiry(pipe, session_id)
            removed, *_ = await pipe.execute()
        return bool(removed)

    # --- hit points -----------------------------------------------------------------------

    async def change_hp(self, session_id: str, token_id: str, delta: int) -> dict | None:
        """Add `delta` to the token's current HP, kept between 0 and its max. Returns the new
        {current, max}, or None if the token has no HP (none set yet, or it was removed)."""
        keys = [_hp_key(session_id), *_all_keys(session_id)]
        result = await self._change_hp(keys=keys, args=[token_id, delta, self._ttl])
        return {"current": int(result[0]), "max": int(result[1])} if result else None

    async def set_hp(self, session_id: str, token_id: str, current: int, max_hp: int) -> bool:
        """Set the token's HP. Returns False if the token doesn't exist."""
        keys = [_tokens_key(session_id), _hp_key(session_id), *_all_keys(session_id)]
        return bool(await self._set_hp(keys=keys, args=[token_id, current, max_hp, self._ttl]))
