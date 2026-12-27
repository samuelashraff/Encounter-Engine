"""Socket.IO event handlers.

Every client -> server event replies through a Socket.IO acknowledgement:
    {"ok": True, ...data}  or  {"ok": False, "error": {"code": "...", "detail": "..."}}
Handlers report failures by raising the errors in exceptions.py; the frontend turns each error's
code into wording for the user.

Each socket's state lives server-side (sio.save_session): the player_id it connected with,
the account it's logged in to (user_id, from the login cookie; None for guests) and, once it
creates or joins one, its session_id. The session is never taken from the message, so
sockets can only touch their own session.

Players are identified by the player_id their browser keeps, not by socket, so reloading the
page (a new socket) is the same player, and two tabs count as one player. Only DMs need an
account: creating a session and taking the DM role require being logged in, and a DM's role
follows their account to any device.

Roles: after joining, each person chooses to be the session's DM (only one; first come, first
served) or a player with a character name. Whoever creates a session is not automatically its
DM. The choice is kept per player for the whole session, and decides what they may do with
tokens (permissions.py).

Hit points: the DM sees every token's HP; players see every player's HP, but of a monster
only whether it's down. That's enforced here, not just on screen: each socket is also in one
of two rooms for its session, the DM's or the table's, and anything carrying HP is sent to each
in the form it may see. Monster HP numbers never reach players' browsers.

Server -> room broadcasts: token_added, token_moved, token_removed, hp_changed, players_changed
(the player count and the cast: who's the DM, who plays whom, and who is connected).
"""
import functools
import logging
from http.cookies import CookieError, SimpleCookie

from pydantic import ValidationError
from socketio.exceptions import ConnectionRefusedError

from models import (AddToken, ChangeHp, ChooseRole, ConnectAuth, CreateSession, JoinSession,
                    LeaveSession, MoveToken, RemoveToken, SetHp)
from auth import LOGIN_COOKIE
from board import in_zone, is_free, spot_for_new_player, token_squares
from exceptions import (AppException, CatalogLoadingException, HpNotSetException,
                        HpOutOfRangeException, HpRequiredException, InvalidRequestException,
                        LoginRequiredException,
                        NameRequiredException, NotInSessionException, OffBoardException,
                        SessionExpiredException, SessionNotFoundException, SpaceTakenException,
                        StartingAreaIsForPlayersException, TokenNotFoundException,
                        UnknownMonsterException)
from monsters import MonsterCatalog
from permissions import (require_can_add_monster, require_can_edit_hp, require_can_move,
                         require_can_remove)
from store import AccountStore, SessionStore, public_member

logger = logging.getLogger("uvicorn.error")


def ok(**data) -> dict:
    return {"ok": True, **data}


def parse(model, data):
    try:
        return model.model_validate(data if data is not None else {})
    except ValidationError as exc:
        first = exc.errors()[0]
        field = ".".join(str(part) for part in first["loc"]) or "request"
        raise InvalidRequestException(f"{field}: {first['msg']}") from None


def shown_hp(token: dict, to_dm: bool) -> dict | None:
    """A token's HP as a viewer may see it: the DM sees everything, players see every player's
    {current, max} but only whether a monster is down."""
    hp = token.get("hp")
    if hp is None or to_dm or token["kind"] == "player":
        return hp
    return {"down": hp["current"] <= 0}


def shown_token(token: dict, to_dm: bool) -> dict:
    """A token as a viewer may see it. For players, a monster's catalog entry loses its "hp"
    (the monster's max HP) too, so nothing about a monster's HP reaches them but "down"."""
    shown = {**token, "hp": shown_hp(token, to_dm)}
    if not to_dm and token["kind"] == "monster":
        shown["monster"] = {k: v for k, v in token["monster"].items() if k != "hp"}
    return shown


def dm_room(session_id: str) -> str:
    return f"{session_id}:dm"


def table_room(session_id: str) -> str:
    """Everyone in the session except the DM (players, and anyone yet to choose a role)."""
    return f"{session_id}:table"


def login_token_from(environ: dict) -> str | None:
    """The login cookie's token from a socket's connection request, if it has one."""
    try:
        cookie = SimpleCookie(environ.get("HTTP_COOKIE", ""))
    except CookieError:
        return None
    morsel = cookie.get(LOGIN_COOKIE)
    return morsel.value if morsel else None


def register_handlers(sio, store: SessionStore, catalog: MonsterCatalog, accounts: AccountStore):
    """Register all socket event handlers with the sio instance."""

    # Placing or moving a token is "is that space free? -> put it there". Both steps run in a
    # board transaction (store.board), which locks the session in the database until it
    # commits, so two players dropping onto the same squares at once can't both succeed.

    def event(name):
        """Register a handler that replies via ack, turning errors into {"ok": False, ...}."""
        def decorate(handler):
            @functools.wraps(handler)
            async def wrapper(sid, data=None):
                try:
                    return await handler(sid, data)
                except AppException as exc:
                    return exc.to_reply()
                except Exception:
                    logger.exception("Error handling %s", name)
                    return AppException().to_reply()  # "internal_error"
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
            raise NotInSessionException()
        session = await store.get_session(session_id)
        if session is None:  # it expired
            await sio.save_session(sid, {**state, "session_id": None})
            raise SessionExpiredException()
        return session

    async def member_of(sid, session_id: str) -> dict | None:
        """This socket's role in the session (its account's, if logged in, else its browser's),
        or None if it hasn't chosen one."""
        state = await sio.get_session(sid)
        return await store.get_member(session_id, state["player_id"], state.get("user_id"))

    def require_in_zone(session: dict, zone: str, x: float, y: float) -> None:
        if not in_zone(session, zone, x, y):
            raise OffBoardException()

    async def ensure_player_token(sid, session_id: str) -> None:
        """Give this socket's player a token if they don't have one: when they first choose
        their role, or when they come back after it was removed. The DM never gets one."""
        member = await member_of(sid, session_id)
        session = await store.get_session(session_id)
        if member is None or member["role"] != "player" or session is None:
            return
        async with store.board(session_id) as board:
            tokens = await board.list_tokens()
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
            hp = member.get("start_hp")  # what they joined with (None for older members)
            await board.add_token(token, x, y, zone, hp)
        await broadcast_token_added(session_id, {**token, "x": x, "y": y, "zone": zone, "hp": hp})

    async def broadcast_token_added(session_id: str, token: dict) -> None:
        await sio.emit("token_added", shown_token(token, True), room=dm_room(session_id))
        await sio.emit("token_added", shown_token(token, False), room=table_room(session_id))

    async def broadcast_hp(session_id: str, token: dict, hp: dict) -> None:
        for to_dm, room in ((True, dm_room(session_id)), (False, table_room(session_id))):
            shown = shown_hp({**token, "hp": hp}, to_dm)
            await sio.emit("hp_changed", {"token_id": token["id"], "hp": shown}, room=room)

    async def assign_view(sid, session_id: str) -> None:
        """Put the socket in the room for what it may see: the DM's (all HP) or the table's."""
        member = await member_of(sid, session_id)
        is_dm = member is not None and member["role"] == "dm"
        await sio.leave_room(sid, table_room(session_id) if is_dm else dm_room(session_id))
        await sio.enter_room(sid, dm_room(session_id) if is_dm else table_room(session_id))

    async def require_token(session_id: str, token_id: str) -> dict:
        token = next((t for t in await store.list_tokens(session_id) if t["id"] == token_id), None)
        if token is None:
            raise TokenNotFoundException()
        return token

    async def players_state(session_id: str) -> dict:
        return {"num_players": await store.player_count(session_id),
                "players": await store.roster(session_id)}

    async def broadcast_players(session_id: str, skip_sid=None):
        await sio.emit("players_changed", await players_state(session_id),
                       room=session_id, skip_sid=skip_sid)

    async def enter(sid, session_id: str):
        state = await sio.get_session(sid)
        await store.add_presence(session_id, state["player_id"], state.get("user_id"))
        await sio.enter_room(sid, session_id)
        await sio.save_session(sid, {**state, "session_id": session_id})
        await assign_view(sid, session_id)
        await broadcast_players(session_id, skip_sid=sid)

    async def leave_current(sid):
        state = await sio.get_session(sid)
        session_id = state.get("session_id")
        if session_id is None:
            return
        await sio.save_session(sid, {**state, "session_id": None})
        for room in (session_id, dm_room(session_id), table_room(session_id)):
            await sio.leave_room(sid, room)
        remaining = await store.remove_presence(session_id, state["player_id"], state.get("user_id"))
        if remaining > 0:
            await broadcast_players(session_id)

    async def session_state(sid, session_id: str) -> dict:
        member = await member_of(sid, session_id)
        to_dm = member is not None and member["role"] == "dm"
        return {
            "session": await store.get_session(session_id),
            "tokens": [shown_token(t, to_dm) for t in await store.list_tokens(session_id)],
            **await players_state(session_id),
            # This player's role ({id, role, name}), or None until they choose one.
            "you": public_member(member) if member else None,
        }

    # --- connection -----------------------------------------------------------------------

    @sio.event
    async def connect(sid, environ, auth=None):
        try:
            player_id = ConnectAuth.model_validate(auth or {}).player_id
        except ValidationError:
            raise ConnectionRefusedError("invalid_player_id") from None
        # Logged in? The browser sends the login cookie with the connection request.
        token = login_token_from(environ)
        found = await accounts.user_for_login(token) if token else None
        await sio.save_session(sid, {"player_id": player_id, "user_id": found[0]["id"] if found else None})

    @sio.event
    async def disconnect(sid, reason=None):
        await leave_current(sid)

    # --- sessions -------------------------------------------------------------------------

    @event("create_session")
    async def create_session(sid, data):
        request = parse(CreateSession, data)
        user_id = (await sio.get_session(sid)).get("user_id")
        if user_id is None:
            raise LoginRequiredException()
        await leave_current(sid)
        session = await store.create_session(request.title, owner_user_id=user_id)
        await enter(sid, session["id"])
        return ok(session=session)

    @event("join_session")
    async def join_session(sid, data):
        request = parse(JoinSession, data)
        if await current_session_id(sid) != request.session_id:
            if not await store.session_exists(request.session_id):
                raise SessionNotFoundException()
            await leave_current(sid)
            await enter(sid, request.session_id)
        await assign_view(sid, request.session_id)  # their role may have changed in another tab
        await ensure_player_token(sid, request.session_id)
        return ok(**await session_state(sid, request.session_id))

    @event("leave_session")
    async def leave_session(sid, data):
        parse(LeaveSession, data)
        await leave_current(sid)
        return ok()

    @event("choose_role")
    async def choose_role(sid, data):
        request = parse(ChooseRole, data)
        session_id = (await require_session(sid))["id"]
        state = await sio.get_session(sid)
        if request.role == "dm" and state.get("user_id") is None:
            raise LoginRequiredException()
        name = start_hp = None
        if request.role == "player":
            if not request.name:
                raise NameRequiredException()
            if request.max_hp is None or request.current_hp is None:
                raise HpRequiredException()
            if request.current_hp > request.max_hp:
                raise HpOutOfRangeException()
            name, start_hp = request.name, {"current": request.current_hp, "max": request.max_hp}
        # Raises DmTakenException if someone else is the DM. If this player already had a role
        # (e.g. they chose in another tab, or on another device with the same account), their
        # earlier choice stands.
        joined = await store.claim_role(session_id, state["player_id"], request.role, name, start_hp,
                                        user_id=state.get("user_id"))
        await assign_view(sid, session_id)
        if joined:
            await broadcast_players(session_id)
            await ensure_player_token(sid, session_id)
        return ok(you=public_member(await member_of(sid, session_id)))

    # --- tokens ---------------------------------------------------------------------------

    @event("add_token")
    async def add_token(sid, data):
        request = parse(AddToken, data)
        session = await require_session(sid)
        session_id = session["id"]
        require_can_add_monster(await member_of(sid, session_id))
        require_in_zone(session, "board", request.x, request.y)
        if not catalog.ready:
            raise CatalogLoadingException()
        monster = catalog.get(request.monster_index)
        if monster is None:
            raise UnknownMonsterException(request.monster_index)

        token = {"id": store.new_token_id(), "kind": "monster", "monster": monster}
        # Monsters start at full health: the catalog's hit points.
        hp = {"current": monster["hp"], "max": monster["hp"]} if monster.get("hp") else None
        async with store.board(session_id) as board:
            if not is_free(await board.list_tokens(), "board", request.x, request.y, token_squares(token)):
                raise SpaceTakenException()
            await board.add_token(token, request.x, request.y, "board", hp)
        placed = {**token, "x": request.x, "y": request.y, "zone": "board", "hp": hp}
        await broadcast_token_added(session_id, placed)
        return ok(token=placed)  # only the DM can add monsters, so the full view

    @event("move_token")
    async def move_token(sid, data):
        request = parse(MoveToken, data)
        session = await require_session(sid)
        session_id = session["id"]
        require_in_zone(session, request.zone, request.x, request.y)
        member = await member_of(sid, session_id)
        async with store.board(session_id) as board:
            tokens = await board.list_tokens()
            moving = next((t for t in tokens if t["id"] == request.token_id), None)
            if moving is None:
                raise TokenNotFoundException()
            require_can_move(member, moving)
            if request.zone == "bench" and moving["kind"] != "player":
                raise StartingAreaIsForPlayersException()
            if not is_free(tokens, request.zone, request.x, request.y, token_squares(moving),
                           ignore_id=moving["id"]):
                raise SpaceTakenException()
            if not await board.move_token(request.token_id, request.x, request.y, request.zone):
                raise TokenNotFoundException()
        await sio.emit("token_moved", {"token_id": request.token_id, "x": request.x,
                                       "y": request.y, "zone": request.zone}, room=session_id)
        return ok()

    @event("remove_token")
    async def remove_token(sid, data):
        request = parse(RemoveToken, data)
        session_id = (await require_session(sid))["id"]
        require_can_remove(await member_of(sid, session_id))
        # Removing a token someone else already removed is fine; only broadcast real removals.
        if await store.remove_token(session_id, request.token_id):
            await sio.emit("token_removed", {"token_id": request.token_id}, room=session_id)
        return ok()

    # --- hit points -----------------------------------------------------------------------

    @event("change_hp")
    async def change_hp(sid, data):
        request = parse(ChangeHp, data)
        session_id = (await require_session(sid))["id"]
        token = await require_token(session_id, request.token_id)
        require_can_edit_hp(await member_of(sid, session_id), token)
        hp = await store.change_hp(session_id, request.token_id, request.delta)
        if hp is None:
            raise HpNotSetException()
        await broadcast_hp(session_id, token, hp)
        return ok(hp=hp)  # whoever may change HP may see it

    @event("set_hp")
    async def set_hp(sid, data):
        request = parse(SetHp, data)
        if request.current > request.max:
            raise HpOutOfRangeException()
        session_id = (await require_session(sid))["id"]
        token = await require_token(session_id, request.token_id)
        require_can_edit_hp(await member_of(sid, session_id), token)
        if not await store.set_hp(session_id, request.token_id, request.current, request.max):
            raise TokenNotFoundException()
        hp = {"current": request.current, "max": request.max}
        await broadcast_hp(session_id, token, hp)
        return ok(hp=hp)
