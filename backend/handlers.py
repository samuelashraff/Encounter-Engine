"""Socket.IO event handlers.

Every client -> server event replies through a Socket.IO acknowledgement:
    {"ok": True, ...data}  or  {"ok": False, "error": "message"}

Each socket's state lives server-side (sio.save_session): the player_id it connected with
and, once it creates or joins one, its session_id. The session is never taken from the
message, so sockets can only touch their own session.

Players are identified by the player_id their browser keeps, not by socket, so reloading the
page (a new socket) is the same player, and two tabs count as one player.

Roles: after joining, each person chooses to be the session's DM (only one; first come, first
served) or a player with a character name. Whoever creates a session is not automatically its
DM. The choice is kept per player for the whole session, and decides what they may do with
tokens (permissions.py).

Server -> room broadcasts: token_added, token_moved, token_removed, players_changed (the player
count and the cast: who's the DM, who plays whom, and who is connected).
"""
import asyncio
import functools
import logging
import weakref

from pydantic import ValidationError
from socketio.exceptions import ConnectionRefusedError

from models import (AddToken, ChooseRole, ConnectAuth, CreateSession, JoinSession, LeaveSession,
                    MoveToken, RemoveToken)
from board import in_zone, is_free, spot_for_new_player, token_squares
from monsters import MonsterCatalog
from permissions import may_add_monster, may_move, may_remove
from store import SessionStore

logger = logging.getLogger("uvicorn.error")


class RequestError(Exception):
    """Raised inside a handler to reply {"ok": False, "error": message}."""


def ok(**data) -> dict:
    return {"ok": True, **data}


def parse(model, data):
    try:
        return model.model_validate(data if data is not None else {})
    except ValidationError as exc:
        first = exc.errors()[0]
        field = ".".join(str(part) for part in first["loc"]) or "request"
        raise RequestError(f"Invalid {field}: {first['msg']}") from None


def register_handlers(sio, store: SessionStore, catalog: MonsterCatalog):
    """Register all socket event handlers with the sio instance."""

    # Placing or moving a token is "is that space free? -> put it there". One lock per session
    # around both steps stops two players dropping onto the same squares at once from both
    # succeeding. The lock lives in this process, which is fine because the app runs as a
    # single process (see the Dockerfile); several workers would need a lock in Redis instead.
    # A lock is dropped once no request holds it, so finished sessions don't pile up.
    board_locks: weakref.WeakValueDictionary[str, asyncio.Lock] = weakref.WeakValueDictionary()

    def board_lock(session_id: str) -> asyncio.Lock:
        lock = board_locks.get(session_id)
        if lock is None:
            lock = board_locks[session_id] = asyncio.Lock()
        return lock

    def event(name):
        """Register a handler that replies via ack and turns errors into {"ok": False}."""
        def decorate(handler):
            @functools.wraps(handler)
            async def wrapper(sid, data=None):
                try:
                    return await handler(sid, data)
                except RequestError as exc:
                    return {"ok": False, "error": str(exc)}
                except Exception:
                    logger.exception("Error handling %s", name)
                    return {"ok": False, "error": "Something went wrong on the server."}
            sio.on(name, wrapper)
            return handler
        return decorate

    async def current_session_id(sid) -> str | None:
        return (await sio.get_session(sid)).get("session_id")

    async def require_session(sid) -> dict:
        """The session this socket has joined; raises if it hasn't joined one (or it expired)."""
        state = await sio.get_session(sid)
        session_id = state.get("session_id")
        if session_id is None:
            raise RequestError("Join a session first.")
        session = await store.get_session(session_id)
        if session is None:  # it expired
            await sio.save_session(sid, {"player_id": state["player_id"]})
            raise RequestError("This session no longer exists.")
        return session

    async def member_of(sid, session_id: str) -> dict | None:
        """This socket's player's role in the session, or None if they haven't chosen one."""
        return await store.get_member(session_id, (await sio.get_session(sid))["player_id"])

    def require(refusal: str | None) -> None:
        """Raise with a permission check's message, if it refused."""
        if refusal is not None:
            raise RequestError(refusal)

    def require_in_zone(session: dict, zone: str, x: float, y: float) -> None:
        if not in_zone(session, zone, x, y):
            raise RequestError("That position is off the board.")

    async def ensure_player_token(session_id: str, player_id: str) -> None:
        """Give a player a token if they don't have one: when they first choose their role,
        or when they come back after it was removed. The DM never gets one."""
        member = await store.get_member(session_id, player_id)
        session = await store.get_session(session_id)
        if member is None or member["role"] != "player" or session is None:
            return
        async with board_lock(session_id):
            tokens = await store.list_tokens(session_id)
            if any(t["kind"] == "player" and t["owner"] == member["id"] for t in tokens):
                return
            spot = spot_for_new_player(tokens, session)
            if spot is None:
                logger.warning("No room for %s's token in session %s", member["name"], session_id)
                return
            zone, x, y = spot
            # `owner` is the member's public id (never their player_id).
            token = {"id": store.new_token_id(), "kind": "player", "owner": member["id"],
                     "name": member["name"]}
            await store.add_token(session_id, token, x, y, zone)
        await sio.emit("token_added", {**token, "x": x, "y": y, "zone": zone}, room=session_id)

    async def players_state(session_id: str) -> dict:
        return {"num_players": await store.player_count(session_id),
                "players": await store.roster(session_id)}

    async def broadcast_players(session_id: str, skip_sid=None):
        await sio.emit("players_changed", await players_state(session_id),
                       room=session_id, skip_sid=skip_sid)

    async def enter(sid, session_id: str):
        state = await sio.get_session(sid)
        await store.add_presence(session_id, state["player_id"])
        await sio.enter_room(sid, session_id)
        await sio.save_session(sid, {**state, "session_id": session_id})
        await broadcast_players(session_id, skip_sid=sid)

    async def leave_current(sid):
        state = await sio.get_session(sid)
        session_id = state.get("session_id")
        if session_id is None:
            return
        await sio.save_session(sid, {"player_id": state["player_id"]})
        await sio.leave_room(sid, session_id)
        remaining = await store.remove_presence(session_id, state["player_id"])
        if remaining > 0:
            await broadcast_players(session_id)

    async def session_state(session_id: str, player_id: str) -> dict:
        return {
            "session": await store.get_session(session_id),
            "tokens": await store.list_tokens(session_id),
            **await players_state(session_id),
            # This player's role ({id, role, name}), or None until they choose one.
            "you": await store.get_member(session_id, player_id),
        }

    # --- connection -----------------------------------------------------------------------

    @sio.event
    async def connect(sid, environ, auth=None):
        try:
            player_id = ConnectAuth.model_validate(auth or {}).player_id
        except ValidationError:
            raise ConnectionRefusedError("A valid player_id is required to connect.") from None
        await sio.save_session(sid, {"player_id": player_id})

    @sio.event
    async def disconnect(sid, reason=None):
        await leave_current(sid)

    # --- sessions -------------------------------------------------------------------------

    @event("create_session")
    async def create_session(sid, data):
        request = parse(CreateSession, data)
        await leave_current(sid)
        session = await store.create_session(request.title)
        await enter(sid, session["id"])
        return ok(session=session)

    @event("join_session")
    async def join_session(sid, data):
        request = parse(JoinSession, data)
        if await current_session_id(sid) != request.session_id:
            if not await store.session_exists(request.session_id):
                raise RequestError("Session not found.")
            await leave_current(sid)
            await enter(sid, request.session_id)
        player_id = (await sio.get_session(sid))["player_id"]
        await ensure_player_token(request.session_id, player_id)
        return ok(**await session_state(request.session_id, player_id))

    @event("leave_session")
    async def leave_session(sid, data):
        parse(LeaveSession, data)
        await leave_current(sid)
        return ok()

    @event("choose_role")
    async def choose_role(sid, data):
        request = parse(ChooseRole, data)
        session_id = (await require_session(sid))["id"]
        if request.role == "player" and not request.name:
            raise RequestError("Enter your character's name.")
        player_id = (await sio.get_session(sid))["player_id"]

        result = await store.claim_role(session_id, player_id, request.role,
                                        request.name if request.role == "player" else None)
        if result == "dm-taken":
            raise RequestError("Someone else is already the DM.")
        if result == "expired":
            raise RequestError("This session no longer exists.")
        if result == "joined":
            await broadcast_players(session_id)
            await ensure_player_token(session_id, player_id)
        # "already-member" (e.g. they chose in another tab): their earlier choice stands.
        return ok(you=await store.get_member(session_id, player_id))

    # --- tokens ---------------------------------------------------------------------------

    @event("add_token")
    async def add_token(sid, data):
        request = parse(AddToken, data)
        session = await require_session(sid)
        session_id = session["id"]
        require(may_add_monster(await member_of(sid, session_id)))
        require_in_zone(session, "board", request.x, request.y)
        if not catalog.ready:
            raise RequestError("Monsters are still loading, try again in a moment.")
        monster = catalog.get(request.monster_index)
        if monster is None:
            raise RequestError("Unknown monster.")

        token = {"id": store.new_token_id(), "kind": "monster", "monster": monster}
        async with board_lock(session_id):
            if not is_free(await store.list_tokens(session_id), "board", request.x, request.y,
                           token_squares(token)):
                raise RequestError("That space is already taken.")
            await store.add_token(session_id, token, request.x, request.y, "board")
        placed = {**token, "x": request.x, "y": request.y, "zone": "board"}
        await sio.emit("token_added", placed, room=session_id)
        return ok(token=placed)

    @event("move_token")
    async def move_token(sid, data):
        request = parse(MoveToken, data)
        session = await require_session(sid)
        session_id = session["id"]
        require_in_zone(session, request.zone, request.x, request.y)
        member = await member_of(sid, session_id)
        async with board_lock(session_id):
            tokens = await store.list_tokens(session_id)
            moving = next((t for t in tokens if t["id"] == request.token_id), None)
            if moving is None:
                raise RequestError("That token no longer exists.")
            require(may_move(member, moving))
            if request.zone == "bench" and moving["kind"] != "player":
                raise RequestError("Only player tokens can wait in the starting area.")
            if not is_free(tokens, request.zone, request.x, request.y, token_squares(moving),
                           ignore_id=moving["id"]):
                raise RequestError("That space is already taken.")
            if not await store.move_token(session_id, request.token_id, request.x, request.y,
                                          request.zone):
                raise RequestError("That token no longer exists.")
        await sio.emit("token_moved", {"token_id": request.token_id, "x": request.x,
                                       "y": request.y, "zone": request.zone}, room=session_id)
        return ok()

    @event("remove_token")
    async def remove_token(sid, data):
        request = parse(RemoveToken, data)
        session_id = (await require_session(sid))["id"]
        require(may_remove(await member_of(sid, session_id)))
        # Removing a token someone else already removed is fine; only broadcast real removals.
        if await store.remove_token(session_id, request.token_id):
            await sio.emit("token_removed", {"token_id": request.token_id}, room=session_id)
        return ok()
