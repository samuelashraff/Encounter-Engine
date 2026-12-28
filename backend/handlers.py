"""Socket.IO event handlers.

Every client -> server event replies through a Socket.IO acknowledgement:
    {"ok": True, ...data}  or  {"ok": False, "error": {"code": "...", "detail": "..."}}
Handlers report failures by raising the errors in exceptions.py; the frontend turns each error's
code into wording for the user.

Each socket's state lives server-side (sio.save_session): the player_id it connected with,
the account it's logged in to (user_id, from the login cookie; None for guests) and, once it
creates or joins one, its session_id. The session is never taken from the message, so
sockets can only touch their own session.

Ids: every row's id is a UUID (see db.py). Clients know a session only by its short code (what
players type and share, and what's in the URL); join_session finds the session by it, and from
then on the server uses the session's id.

Players are identified by the player_id their browser keeps, not by socket, so reloading the
page (a new socket) is the same player, and two tabs count as one player. Only DMs need an
account: creating a session and taking the DM role require being logged in, and a DM's role
follows their account to any device.

Roles: after joining, each person chooses to be the session's DM (only one; first come, first
served) or a player with a character name. Whoever creates a session is not automatically its
DM. The choice is kept per player for the whole session, and decides what they may do with
tokens (permissions.py).

Keeping sessions: a session belongs to the account that created it and is kept until that
account deletes it (list_my_sessions, delete_session). Deleting one sends everyone still in it
session_deleted.

Saved encounters: the DM can save the monsters on the board under a name in their account
(save_encounter) and load a saved one onto any session they're the DM of (load_encounter),
which replaces the monsters there. Players' tokens stay put; a saved monster whose space a
player's token now holds is skipped. Loaded monsters start at full health.

Combat (combat.py): the DM starts it, everyone fills in their initiative (the DM anyone's, a
player their own), the DM begins it, and turns go round: the DM moves them on (or back), and
the player whose turn it is can end it. Players see the whole order, but not monsters'
initiative numbers. Every change is broadcast as combat_changed, shaped per room like HP.

Hit points: the DM sees every token's HP; players see every player's HP, but of a monster
only whether it's down. That's enforced here, not just on screen: each socket is also in one
of two rooms for its session, the DM's or the table's, and anything carrying HP is sent to each
in the form it may see. Monster HP numbers never reach players' browsers.

Server -> room broadcasts: token_added, token_moved, token_removed, hp_changed, players_changed
(the player count and the cast: who's the DM, who plays whom, and who is connected),
combat_changed, and session_deleted.
"""
import functools
import logging
from http.cookies import CookieError, SimpleCookie

from pydantic import BaseModel, ValidationError
from pydantic_core import to_jsonable_python
from socketio.exceptions import ConnectionRefusedError

from auth import LOGIN_COOKIE
from board import in_zone, is_free, spot_for_new_player, token_squares
from combat import describe, free_number, in_order, step
from exceptions import (AppException, CatalogLoadingException, CombatInProgressException,
                        EncounterNotFoundException,
                        HpNotSetException, HpOutOfRangeException, HpRequiredException,
                        InvalidRequestException, LoginRequiredException,
                        NameRequiredException, NoCombatException, NoOneCanActException,
                        NothingToSaveException, NotInSessionException, NotTiedException,
                        OffBoardException, TurnChangedException, TurnsNotStartedException,
                        SessionExpiredException, SessionNotFoundException, SpaceTakenException,
                        StartingAreaIsForPlayersException, TokenNotFoundException,
                        UnknownMonsterException)
from models.combat import (BeginCombat, BoardSnapshot, Combat, CombatChanged, CombatState, EndCombat,
                           MoveInOrder, NextTurn, PreviousTurn, SetInitiative, StartCombat)
from models.encounters import DeleteEncounter, ListEncounters, LoadEncounter, SaveEncounter, SavedMonster
from models.hit_points import ChangeHp, HiddenHitPoints, HitPoints, HpChanged, SetHp
from models.monsters import MonsterInfo
from models.sessions import (ChooseRole, ConnectAuth, CreateSession, DeleteSession, JoinSession, LeaveSession,
                             ListMySessions, Member, MemberInfo, PlayersState, Session, SessionDeleted,
                             SessionInfo, SessionState, SocketState)
from models.tokens import (AddToken, MonsterToken, MoveToken, PlayerToken, RemoveToken, SeenToken,
                           TableMonsterToken, Token, TokenMoved, TokenRemoved)
from monsters import MonsterCatalog, footprint_squares
from permissions import (require_can_add_monster, require_can_edit_hp, require_can_end_turn,
                         require_can_move, require_can_remove, require_can_run_combat,
                         require_can_set_initiative, require_can_use_encounters)
from store import AccountStore, EncounterStore, SessionStore

logger = logging.getLogger("uvicorn.error")


def as_json(value):
    """Models (and lists or dicts of them) as JSON-ready values, for sending to clients."""
    return to_jsonable_python(value)


def ok(**data) -> dict:
    """A successful reply: {"ok": True, ...data}, with any models in it as JSON."""
    return {"ok": True, **as_json(data)}


def parse(model, data):
    try:
        return model.model_validate(data if data is not None else {})
    except ValidationError as exc:
        first = exc.errors()[0]
        field = ".".join(str(part) for part in first["loc"]) or "request"
        raise InvalidRequestException(f"{field}: {first['msg']}") from None


def shown_hp(token: Token, hp: HitPoints | None, to_dm: bool) -> HitPoints | HiddenHitPoints | None:
    """A token's HP as a viewer may see it: the DM sees everything, players see every player's
    HP but only whether a monster is down."""
    if hp is None or to_dm or isinstance(token, PlayerToken):
        return hp
    return HiddenHitPoints(down=hp.current <= 0)


def shown_token(token: Token, to_dm: bool) -> SeenToken:
    """A token as a viewer may see it. For players, a monster's catalog entry loses its HP
    (the monster's max) too, so nothing about a monster's HP reaches them but "down"."""
    if to_dm or isinstance(token, PlayerToken):
        return token
    return TableMonsterToken(id=token.id, x=token.x, y=token.y, zone=token.zone, number=token.number,
                             monster=MonsterInfo.model_validate(token.monster, from_attributes=True),
                             hp=shown_hp(token, token.hp, to_dm))


def shown_combat(combat: CombatState | None, tokens: list[Token], to_dm: bool) -> CombatState | None:
    """A combat (combat.describe) as a viewer may see it: players get the whole order, but
    only players' initiative numbers, not monsters'."""
    if combat is None or to_dm:
        return combat
    players = {t.id for t in tokens if isinstance(t, PlayerToken)}
    return combat.model_copy(update={"initiative": {k: v for k, v in combat.initiative.items() if k in players}})


def member_info(member: Member) -> MemberInfo:
    """What clients may see of a member: not their starting HP."""
    return MemberInfo.model_validate(member, from_attributes=True)


def session_info(session: Session) -> SessionInfo:
    """What clients see of a session: its code, not its id."""
    return SessionInfo.model_validate(session, from_attributes=True)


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


def register_handlers(sio, store: SessionStore, catalog: MonsterCatalog, accounts: AccountStore,
                      encounter_store: EncounterStore):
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

    async def emit(event_name: str, message: BaseModel, room: str, skip_sid=None) -> None:
        await sio.emit(event_name, as_json(message), room=room, skip_sid=skip_sid)

    async def state_of(sid) -> SocketState:
        return await sio.get_session(sid)

    async def update_state(sid, **changes) -> None:
        await sio.save_session(sid, (await state_of(sid)).model_copy(update=changes))

    async def require_session(sid) -> Session:
        """The session this socket has joined; raises if it hasn't joined one (or it expired)."""
        session_id = (await state_of(sid)).session_id
        if session_id is None:
            raise NotInSessionException()
        session = await store.get_session(session_id)
        if session is None:  # it expired
            await update_state(sid, session_id=None)
            raise SessionExpiredException()
        return session

    async def require_user_id(sid) -> str:
        """The account this socket is logged in to; raises if it's a guest's."""
        user_id = (await state_of(sid)).user_id
        if user_id is None:
            raise LoginRequiredException()
        return user_id

    async def member_of(sid, session_id: str) -> Member | None:
        """This socket's role in the session (its account's, if logged in, else its browser's),
        or None if it hasn't chosen one."""
        state = await state_of(sid)
        return await store.get_member(session_id, state.player_id, state.user_id)

    def require_in_zone(session: Session, zone: str, x: float, y: float) -> None:
        if not in_zone(session, zone, x, y):
            raise OffBoardException()

    async def ensure_player_token(sid, session_id: str) -> None:
        """Give this socket's player a token if they don't have one: when they first choose
        their role, or when they come back after it was removed. The DM never gets one."""
        member = await member_of(sid, session_id)
        session = await store.get_session(session_id)
        if member is None or member.role != "player" or session is None:
            return
        async with store.board(session_id) as board:
            tokens = await board.list_tokens()
            if any(isinstance(t, PlayerToken) and t.owner == member.id for t in tokens):
                return
            spot = spot_for_new_player(tokens, session)
            if spot is None:
                logger.warning("No room for %s's token in session %s", member.name, session_id)
                return
            zone, x, y = spot
            # `owner` is the member's public id (never their player_id). The token starts with
            # the HP they joined with (None for older members).
            token = PlayerToken(id=store.new_token_id(), owner=member.id, name=member.name,
                                x=x, y=y, zone=zone, hp=member.start_hp)
            await board.add_token(token)
            combat = await combat_snapshot(board)
        await broadcast_token_added(session_id, token)
        await broadcast_combat(session_id, combat)  # in combat, they join the order unrolled

    async def broadcast_token_added(session_id: str, token: Token) -> None:
        await emit("token_added", shown_token(token, True), room=dm_room(session_id))
        await emit("token_added", shown_token(token, False), room=table_room(session_id))

    async def combat_snapshot(board) -> BoardSnapshot | None:
        """The combat, turn order and tokens, inside a board transaction, to broadcast once it
        commits; None if there's no combat."""
        return await board.snapshot() if await board.combat() else None

    async def broadcast_combat(session_id: str, snapshot: BoardSnapshot | None, ended: bool = False) -> None:
        """Send everyone the combat as they may see it (after a change). Does nothing for a
        session without combat, unless it just `ended`."""
        if snapshot is None and not ended:
            return
        combat, tokens = (describe(snapshot), snapshot.tokens) if snapshot else (None, [])
        for to_dm, room in ((True, dm_room(session_id)), (False, table_room(session_id))):
            await emit("combat_changed", CombatChanged(combat=shown_combat(combat, tokens, to_dm)), room=room)

    async def broadcast_hp(session_id: str, token: Token, hp: HitPoints) -> None:
        for to_dm, room in ((True, dm_room(session_id)), (False, table_room(session_id))):
            await emit("hp_changed", HpChanged(token_id=token.id, hp=shown_hp(token, hp, to_dm)), room=room)

    async def assign_view(sid, session_id: str) -> None:
        """Put the socket in the room for what it may see: the DM's (all HP) or the table's."""
        member = await member_of(sid, session_id)
        is_dm = member is not None and member.role == "dm"
        await sio.leave_room(sid, table_room(session_id) if is_dm else dm_room(session_id))
        await sio.enter_room(sid, dm_room(session_id) if is_dm else table_room(session_id))

    async def require_token(session_id: str, token_id: str) -> Token:
        token = next((t for t in await store.list_tokens(session_id) if t.id == token_id), None)
        if token is None:
            raise TokenNotFoundException()
        return token

    async def players_state(session_id: str) -> PlayersState:
        return PlayersState(num_players=await store.player_count(session_id), players=await store.roster(session_id))

    async def broadcast_players(session_id: str, skip_sid=None):
        await emit("players_changed", await players_state(session_id), room=session_id, skip_sid=skip_sid)

    async def enter(sid, session_id: str):
        state = await state_of(sid)
        await store.add_presence(session_id, state.player_id, state.user_id)
        await sio.enter_room(sid, session_id)
        await update_state(sid, session_id=session_id)
        await assign_view(sid, session_id)
        await broadcast_players(session_id, skip_sid=sid)

    async def leave_current(sid):
        state = await state_of(sid)
        session_id = state.session_id
        if session_id is None:
            return
        await update_state(sid, session_id=None)
        for room in (session_id, dm_room(session_id), table_room(session_id)):
            await sio.leave_room(sid, room)
        remaining = await store.remove_presence(session_id, state.player_id, state.user_id)
        if remaining > 0:
            await broadcast_players(session_id)

    async def session_state(sid, session_id: str) -> SessionState:
        member = await member_of(sid, session_id)
        to_dm = member is not None and member.role == "dm"
        session = await store.get_session(session_id)
        snapshot = await store.snapshot(session_id)
        players = await players_state(session_id)
        return SessionState(
            session=session_info(session) if session else None,
            tokens=[shown_token(t, to_dm) for t in snapshot.tokens],
            combat=shown_combat(describe(snapshot), snapshot.tokens, to_dm),
            num_players=players.num_players,
            players=players.players,
            you=member_info(member) if member else None,  # None until they choose a role
        )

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
        await sio.save_session(sid, SocketState(player_id=player_id, user_id=found.user.id if found else None))

    @sio.event
    async def disconnect(sid, reason=None):
        await leave_current(sid)

    # --- sessions -------------------------------------------------------------------------

    @event("create_session")
    async def create_session(sid, data):
        request = parse(CreateSession, data)
        user_id = await require_user_id(sid)
        await leave_current(sid)
        session = await store.create_session(request.title, owner_user_id=user_id)
        await enter(sid, session.id)
        return ok(session=session_info(session))

    @event("join_session")
    async def join_session(sid, data):
        request = parse(JoinSession, data)
        session = await store.find_session(request.code)
        if session is None:
            raise SessionNotFoundException()
        if (await state_of(sid)).session_id != session.id:
            await leave_current(sid)
            await enter(sid, session.id)
        await assign_view(sid, session.id)  # their role may have changed in another tab
        await ensure_player_token(sid, session.id)
        return ok(**dict(await session_state(sid, session.id)))

    @event("leave_session")
    async def leave_session(sid, data):
        parse(LeaveSession, data)
        await leave_current(sid)
        return ok()

    @event("list_my_sessions")
    async def list_my_sessions(sid, data):
        parse(ListMySessions, data)
        return ok(sessions=await store.owned_sessions(await require_user_id(sid)))

    @event("delete_session")
    async def delete_session(sid, data):
        request = parse(DeleteSession, data)
        session_id = await store.delete_session(request.code, await require_user_id(sid))
        # Anyone still in it is sent back to the start (their next request would fail anyway).
        await emit("session_deleted", SessionDeleted(code=request.code), room=session_id)
        return ok()

    @event("choose_role")
    async def choose_role(sid, data):
        request = parse(ChooseRole, data)
        session_id = (await require_session(sid)).id
        state = await state_of(sid)
        if request.role == "dm" and state.user_id is None:
            raise LoginRequiredException()
        name = start_hp = None
        if request.role == "player":
            if not request.name:
                raise NameRequiredException()
            if request.max_hp is None or request.current_hp is None:
                raise HpRequiredException()
            if request.current_hp > request.max_hp:
                raise HpOutOfRangeException()
            name, start_hp = request.name, HitPoints(current=request.current_hp, max=request.max_hp)
        # Raises DmTakenException if someone else is the DM. If this player already had a role
        # (e.g. they chose in another tab, or on another device with the same account), their
        # earlier choice stands.
        joined = await store.claim_role(session_id, state.player_id, request.role, name, start_hp,
                                        user_id=state.user_id)
        await assign_view(sid, session_id)
        if joined:
            await broadcast_players(session_id)
            await ensure_player_token(sid, session_id)
        return ok(you=member_info(await member_of(sid, session_id)))

    # --- tokens ---------------------------------------------------------------------------

    @event("add_token")
    async def add_token(sid, data):
        request = parse(AddToken, data)
        session = await require_session(sid)
        require_can_add_monster(await member_of(sid, session.id))
        require_in_zone(session, "board", request.x, request.y)
        if not catalog.ready:
            raise CatalogLoadingException()
        monster = catalog.get(request.monster_index)
        if monster is None:
            raise UnknownMonsterException(request.monster_index)

        # Monsters start at full health: the catalog's hit points.
        hp = HitPoints(current=monster.hp, max=monster.hp) if monster.hp else None
        async with store.board(session.id) as board:
            tokens = await board.list_tokens()
            if not is_free(tokens, "board", request.x, request.y, footprint_squares(monster)):
                raise SpaceTakenException()
            token = MonsterToken(id=store.new_token_id(), monster=monster, x=request.x, y=request.y, hp=hp,
                                 number=free_number(tokens, monster.index))  # "Goblin 2"
            await board.add_token(token)
            combat = await combat_snapshot(board)
        await broadcast_token_added(session.id, token)
        await broadcast_combat(session.id, combat)  # in combat, it joins the order unrolled
        return ok(token=token)  # only the DM can add monsters, so the full view

    @event("move_token")
    async def move_token(sid, data):
        request = parse(MoveToken, data)
        session = await require_session(sid)
        require_in_zone(session, request.zone, request.x, request.y)
        member = await member_of(sid, session.id)
        async with store.board(session.id) as board:
            tokens = await board.list_tokens()
            moving = next((t for t in tokens if t.id == request.token_id), None)
            if moving is None:
                raise TokenNotFoundException()
            require_can_move(member, moving)
            if request.zone == "bench" and not isinstance(moving, PlayerToken):
                raise StartingAreaIsForPlayersException()
            if not is_free(tokens, request.zone, request.x, request.y, token_squares(moving), ignore_id=moving.id):
                raise SpaceTakenException()
            if not await board.move_token(request.token_id, request.x, request.y, request.zone):
                raise TokenNotFoundException()
        await emit("token_moved", TokenMoved(token_id=request.token_id, x=request.x, y=request.y, zone=request.zone),
                   room=session.id)
        return ok()

    @event("remove_token")
    async def remove_token(sid, data):
        request = parse(RemoveToken, data)
        session_id = (await require_session(sid)).id
        require_can_remove(await member_of(sid, session_id))
        async with store.board(session_id) as board:
            await pass_turn_if_theirs(board, request.token_id)
            removed = await board.remove_token(request.token_id)
            combat = await combat_snapshot(board)
        # Removing a token someone else already removed is fine; only broadcast real removals.
        if removed:
            await emit("token_removed", TokenRemoved(token_id=request.token_id), room=session_id)
            await broadcast_combat(session_id, combat)
        return ok()

    # --- hit points -----------------------------------------------------------------------

    @event("change_hp")
    async def change_hp(sid, data):
        request = parse(ChangeHp, data)
        session_id = (await require_session(sid)).id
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
        session_id = (await require_session(sid)).id
        token = await require_token(session_id, request.token_id)
        require_can_edit_hp(await member_of(sid, session_id), token)
        if not await store.set_hp(session_id, request.token_id, request.current, request.max):
            raise TokenNotFoundException()
        hp = HitPoints(current=request.current, max=request.max)
        await broadcast_hp(session_id, token, hp)
        return ok(hp=hp)

    # --- saved encounters -----------------------------------------------------------------

    async def require_dm_account(sid) -> tuple[Session, str]:
        """For saving and loading encounters: this socket's session, and its account, which
        must be the session's DM."""
        session = await require_session(sid)
        require_can_use_encounters(await member_of(sid, session.id))
        return session, await require_user_id(sid)

    @event("list_encounters")
    async def list_encounters(sid, data):
        parse(ListEncounters, data)
        return ok(encounters=await encounter_store.list_for(await require_user_id(sid)))

    @event("save_encounter")
    async def save_encounter(sid, data):
        request = parse(SaveEncounter, data)
        session, user_id = await require_dm_account(sid)
        # What each monster is, where it stands and its max HP (it comes back at full health).
        monsters = [SavedMonster(monster=t.monster, x=t.x, y=t.y, hp_max=t.hp.max if t.hp else None)
                    for t in await store.list_tokens(session.id) if isinstance(t, MonsterToken)]
        if not monsters:
            raise NothingToSaveException()
        return ok(**dict(await encounter_store.save(user_id, request.name, monsters)))

    @event("load_encounter")
    async def load_encounter(sid, data):
        request = parse(LoadEncounter, data)
        session, user_id = await require_dm_account(sid)
        encounter = await encounter_store.get(user_id, request.encounter_id)
        if encounter is None:
            raise EncounterNotFoundException()
        placed: list[MonsterToken] = []
        skipped = 0
        async with store.board(session.id) as board:
            for token in await board.list_tokens():  # the monsters' turns pass to whoever's next
                if isinstance(token, MonsterToken):
                    await pass_turn_if_theirs(board, token.id)
            removed = await board.remove_monsters()
            occupied = await board.list_tokens()  # the players' tokens, then each monster placed
            for saved in encounter.monsters:
                # Skip a monster whose space a player's token holds now (or that's off this board).
                if (not in_zone(session, "board", saved.x, saved.y)
                        or not is_free(occupied, "board", saved.x, saved.y, footprint_squares(saved.monster))):
                    skipped += 1
                    continue
                hp = HitPoints(current=saved.hp_max, max=saved.hp_max) if saved.hp_max else None
                token = MonsterToken(id=store.new_token_id(), monster=saved.monster, x=saved.x, y=saved.y, hp=hp,
                                     number=free_number(occupied, saved.monster.index))
                await board.add_token(token)
                occupied.append(token)
                placed.append(token)
            combat = await combat_snapshot(board)
        for token_id in removed:
            await emit("token_removed", TokenRemoved(token_id=token_id), room=session.id)
        for token in placed:
            await broadcast_token_added(session.id, token)
        await broadcast_combat(session.id, combat)
        return ok(placed=len(placed), skipped=skipped)

    @event("delete_encounter")
    async def delete_encounter(sid, data):
        request = parse(DeleteEncounter, data)
        if not await encounter_store.delete(await require_user_id(sid), request.encounter_id):
            raise EncounterNotFoundException()
        return ok()

    # --- combat (see combat.py) -----------------------------------------------------------

    async def pass_turn_if_theirs(board, token_id: str) -> None:
        """Before a token leaves the order (removed, or its initiative cleared): if it's its
        turn, the turn passes to whoever's next (or to nobody, if no one else can act)."""
        combat = await board.combat()
        if combat is None or combat.turn != token_id:
            return
        following = step(in_order(await board.ranked(), await board.list_tokens()), token_id, combat.round)
        if following is None or following[0] == token_id:
            await board.update_combat(turn_token_id=None)
        else:
            await board.update_combat(turn_token_id=following[0], round=following[1])

    async def require_combat(board) -> Combat:
        combat = await board.combat()
        if combat is None:
            raise NoCombatException()
        return combat

    @event("start_combat")
    async def start_combat(sid, data):
        parse(StartCombat, data)
        session_id = (await require_session(sid)).id
        require_can_run_combat(await member_of(sid, session_id))
        async with store.board(session_id) as board:
            if await board.combat() is not None:
                raise CombatInProgressException()
            await board.start_combat()
            combat = await combat_snapshot(board)
        await broadcast_combat(session_id, combat)
        return ok()

    @event("set_initiative")
    async def set_initiative(sid, data):
        request = parse(SetInitiative, data)
        session_id = (await require_session(sid)).id
        member = await member_of(sid, session_id)
        async with store.board(session_id) as board:
            await require_combat(board)
            token = next((t for t in await board.list_tokens() if t.id == request.token_id), None)
            if token is None:
                raise TokenNotFoundException()
            require_can_set_initiative(member, token)
            if request.initiative is None:  # leaving the order
                await pass_turn_if_theirs(board, token.id)
            await board.set_initiative(token.id, request.initiative)
            combat = await combat_snapshot(board)
        await broadcast_combat(session_id, combat)
        return ok()

    @event("move_in_order")
    async def move_in_order(sid, data):
        request = parse(MoveInOrder, data)
        session_id = (await require_session(sid)).id
        require_can_run_combat(await member_of(sid, session_id))
        async with store.board(session_id) as board:
            await require_combat(board)
            ranked = await board.ranked()
            ids = [r.token_id for r in ranked]
            if request.token_id not in ids:
                raise NotTiedException()
            here = ids.index(request.token_id)
            there = here - 1 if request.direction == "up" else here + 1
            if not 0 <= there < len(ids) or ranked[there].initiative != ranked[here].initiative:
                raise NotTiedException()
            # Put the tied group in its current order with the two swapped (higher goes first).
            tied = [r.token_id for r in ranked if r.initiative == ranked[here].initiative]
            a, b = tied.index(ids[here]), tied.index(ids[there])
            tied[a], tied[b] = tied[b], tied[a]
            await board.set_tiebreaks({token_id: len(tied) - position for position, token_id in enumerate(tied)})
            combat = await combat_snapshot(board)
        await broadcast_combat(session_id, combat)
        return ok()

    @event("begin_combat")
    async def begin_combat(sid, data):
        parse(BeginCombat, data)
        session_id = (await require_session(sid)).id
        require_can_run_combat(await member_of(sid, session_id))
        async with store.board(session_id) as board:
            if (await require_combat(board)).phase == "running":
                raise CombatInProgressException()
            first = step(in_order(await board.ranked(), await board.list_tokens()), None, 0)
            if first is None:
                raise NoOneCanActException()
            await board.update_combat(phase="running", turn_token_id=first[0], round=first[1])
            combat = await combat_snapshot(board)
        await broadcast_combat(session_id, combat)
        return ok()

    async def move_turn(sid, from_token_id: str | None, forwards: bool) -> None:
        session_id = (await require_session(sid)).id
        member = await member_of(sid, session_id)
        async with store.board(session_id) as board:
            combat = await require_combat(board)
            if combat.phase != "running":
                raise TurnsNotStartedException()
            if combat.turn != from_token_id:  # someone else moved it on first
                raise TurnChangedException()
            tokens = await board.list_tokens()
            if forwards:  # the DM, or the player whose turn it is (ending it)
                require_can_end_turn(member, next((t for t in tokens if t.id == combat.turn), None))
            else:
                require_can_run_combat(member)
            moved = step(in_order(await board.ranked(), tokens), combat.turn, combat.round, forwards)
            if moved is None:
                raise NoOneCanActException()
            await board.update_combat(turn_token_id=moved[0], round=moved[1])
            snapshot = await combat_snapshot(board)
        await broadcast_combat(session_id, snapshot)

    @event("next_turn")
    async def next_turn(sid, data):
        request = parse(NextTurn, data)
        await move_turn(sid, request.from_token_id, forwards=True)
        return ok()

    @event("previous_turn")
    async def previous_turn(sid, data):
        request = parse(PreviousTurn, data)
        await move_turn(sid, request.from_token_id, forwards=False)
        return ok()

    @event("end_combat")
    async def end_combat(sid, data):
        parse(EndCombat, data)
        session_id = (await require_session(sid)).id
        require_can_run_combat(await member_of(sid, session_id))
        async with store.board(session_id) as board:
            await require_combat(board)
            await board.end_combat()
        await broadcast_combat(session_id, None, ended=True)
        return ok()
