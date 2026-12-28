"""Sessions, the people in them (the cast), and joining and leaving."""
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, Field

from models.base import PlayerId, Request, Role, SessionCode
from models.combat import CombatState
from models.hit_points import CurrentHp, HitPoints, MaxHp
from models.tokens import SeenToken


# --- kept ----------------------------------------------------------------------------------

class Session(BaseModel):
    id: str
    code: str  # what players type and share to join
    title: str
    cols: int  # the board's size, in grid squares
    rows: int


class SocketState(BaseModel):
    """What the server remembers about each socket (sio.save_session): the browser it
    connected from, the account it's logged in to (None for guests) and, once it creates or
    joins one, its session."""
    player_id: str
    user_id: str | None = None
    session_id: str | None = None


class Member(BaseModel):
    """Someone who has chosen a role in a session: its DM, or a player with a character."""
    id: str  # public: for the cast and token owners (their player_id stays private)
    role: Role
    name: str | None = None  # the character's (players only)
    start_hp: HitPoints | None = None  # what a player joined with, for (re)creating their token


# --- requests ------------------------------------------------------------------------------

class ConnectAuth(BaseModel):
    """The `auth` data a client sends when its socket connects."""
    player_id: PlayerId


class CreateSession(Request):
    title: Annotated[str, Field(min_length=1, max_length=60)]


class JoinSession(Request):
    code: SessionCode


class LeaveSession(Request):
    pass


class ListMySessions(Request):
    pass


class DeleteSession(Request):
    code: SessionCode


class ChooseRole(Request):
    """Join the session's cast: as its DM (one per session) or as a player with a character.
    Players give the character's name, max HP and current HP (which can be lower)."""
    role: Role
    name: Annotated[str, Field(min_length=1, max_length=30)] | None = None
    max_hp: MaxHp | None = None
    current_hp: CurrentHp | None = None


# --- sent ----------------------------------------------------------------------------------

class SessionInfo(BaseModel):
    """A session as clients see it: they know it by its code; its id stays on the server."""
    code: str
    title: str
    cols: int
    rows: int


class MemberInfo(BaseModel):
    """A member as clients see them ("you"): not their starting HP."""
    id: str
    role: Role
    name: str | None


class CastMember(MemberInfo):
    online: bool  # connected right now (on any device, for a logged-in DM)


class PlayersState(BaseModel):
    """players_changed: how many are connected, and the cast (the DM first)."""
    num_players: int
    players: list[CastMember]


class SessionState(PlayersState):
    """The reply to join_session: everything a client needs to show the session."""
    session: SessionInfo | None
    tokens: list[SeenToken]
    combat: CombatState | None
    you: MemberInfo | None  # None until this person chooses a role


class OwnedSession(BaseModel):
    """One of a DM's sessions, for "My sessions"."""
    code: str
    title: str
    created_at: datetime
    updated_at: datetime  # moves with every change and visit
    online: int  # how many people are in it right now


class SessionDeleted(BaseModel):
    """session_deleted"""
    code: str
