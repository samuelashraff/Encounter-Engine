"""All Redis access for sessions and tokens.

Keys per session:
    session:{id}            hash   title
    session:{id}:users      set    socket ids of connected members
    session:{id}:tokens     hash   token_id -> JSON {id, kind, monster}
    session:{id}:positions  hash   token_id -> JSON {x, y}

Every write is a single atomic Redis operation (or MULTI / Lua script), so concurrent
events can't overwrite each other the way the old read-modify-write JSON blob did.
"""
import json
import secrets

# Move only if the token still exists, so a move can't resurrect a token removed a moment ago.
MOVE_TOKEN_LUA = """
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 1 then
    redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
    return 1
end
return 0
"""

# Remove a member; when the last one leaves, delete the whole session.
REMOVE_MEMBER_LUA = """
redis.call('SREM', KEYS[1], ARGV[1])
local remaining = redis.call('SCARD', KEYS[1])
if remaining == 0 then
    redis.call('DEL', KEYS[1], KEYS[2], KEYS[3], KEYS[4])
end
return remaining
"""


def _session_key(session_id: str) -> str:
    return f"session:{session_id}"


def _users_key(session_id: str) -> str:
    return f"session:{session_id}:users"


def _tokens_key(session_id: str) -> str:
    return f"session:{session_id}:tokens"


def _positions_key(session_id: str) -> str:
    return f"session:{session_id}:positions"


class SessionStore:
    def __init__(self, redis):
        self._redis = redis
        self._move_token = redis.register_script(MOVE_TOKEN_LUA)
        self._remove_member = redis.register_script(REMOVE_MEMBER_LUA)

    # --- sessions -------------------------------------------------------------------------

    async def create_session(self, title: str) -> dict:
        while True:
            session_id = secrets.token_hex(4)
            # HSETNX only succeeds if the field is new, so an (unlikely) id collision retries.
            if await self._redis.hsetnx(_session_key(session_id), "title", title):
                return {"id": session_id, "title": title}

    async def get_session(self, session_id: str) -> dict | None:
        title = await self._redis.hget(_session_key(session_id), "title")
        return None if title is None else {"id": session_id, "title": title}

    async def session_exists(self, session_id: str) -> bool:
        return bool(await self._redis.exists(_session_key(session_id)))

    # --- members --------------------------------------------------------------------------

    async def add_member(self, session_id: str, sid: str) -> int:
        """Add a socket to the session and return the new member count."""
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.sadd(_users_key(session_id), sid)
            pipe.scard(_users_key(session_id))
            _, count = await pipe.execute()
        return count

    async def remove_member(self, session_id: str, sid: str) -> int:
        """Remove a socket and return how many remain (the session is deleted at zero)."""
        keys = [_users_key(session_id), _session_key(session_id),
                _tokens_key(session_id), _positions_key(session_id)]
        return await self._remove_member(keys=keys, args=[sid])

    async def member_count(self, session_id: str) -> int:
        return await self._redis.scard(_users_key(session_id))

    # --- tokens ---------------------------------------------------------------------------

    @staticmethod
    def new_token_id() -> str:
        return secrets.token_hex(6)

    async def list_tokens(self, session_id: str) -> list[dict]:
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.hgetall(_tokens_key(session_id))
            pipe.hgetall(_positions_key(session_id))
            tokens, positions = await pipe.execute()
        result = []
        for token_id, token_json in tokens.items():
            position = positions.get(token_id)
            if position is not None:
                result.append({**json.loads(token_json), **json.loads(position)})
        return result

    async def add_token(self, session_id: str, token: dict, x: float, y: float) -> None:
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.hset(_tokens_key(session_id), token["id"], json.dumps(token))
            pipe.hset(_positions_key(session_id), token["id"], json.dumps({"x": x, "y": y}))
            await pipe.execute()

    async def move_token(self, session_id: str, token_id: str, x: float, y: float) -> bool:
        """Returns False if the token doesn't exist (e.g. it was just removed)."""
        keys = [_tokens_key(session_id), _positions_key(session_id)]
        moved = await self._move_token(keys=keys, args=[token_id, json.dumps({"x": x, "y": y})])
        return bool(moved)

    async def remove_token(self, session_id: str, token_id: str) -> bool:
        """Returns True if the token existed and was removed."""
        async with self._redis.pipeline(transaction=True) as pipe:
            pipe.hdel(_tokens_key(session_id), token_id)
            pipe.hdel(_positions_key(session_id), token_id)
            removed, _ = await pipe.execute()
        return bool(removed)
