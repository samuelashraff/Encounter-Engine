"""Validated shapes of the messages clients send. Anything else is rejected before it reaches the database."""
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints

from auth import MAX_PASSWORD_LENGTH

# Positions are in grid squares and mark a token's centre. This is only a sanity limit; the
# handlers also check positions against the session's actual board size.
MAX_BOARD_SQUARES = 500
Coordinate = Annotated[float, Field(ge=0, le=MAX_BOARD_SQUARES, allow_inf_nan=False)]
# Ids are lowercase UUIDs (db.py), except a session's, which clients never see: they know a
# session by its code, the 8 hex characters players type and share.
UuidString = Annotated[str, Field(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")]
SessionCode = Annotated[str, Field(pattern=r"^[0-9a-f]{8}$")]
# Hit points. The upper limit is only a sanity check (the Tarrasque has 676).
MAX_HP = 9999
HitPoints = Annotated[int, Field(ge=0, le=MAX_HP)]
MaxHitPoints = Annotated[int, Field(ge=1, le=MAX_HP)]
TokenId = UuidString
# The UUID the browser generates once and keeps, so a player survives reloads.
PlayerId = UuidString
EncounterId = UuidString


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


# --- account endpoints (HTTP request bodies) --------------------------------------------------

class AccountRequest(BaseModel):
    """Like Request, but without trimming whitespace: a password must stay exactly as typed."""
    model_config = ConfigDict(extra="forbid")


Password = Annotated[str, Field(min_length=1, max_length=MAX_PASSWORD_LENGTH)]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


class SignUp(AccountRequest):
    email: EmailStr
    password: Password  # the rule itself (8+ characters, a number) is auth.check_password_rules
    display_name: DisplayName


class LogIn(AccountRequest):
    email: EmailStr
    password: Password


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


# --- combat ---------------------------------------------------------------------------------

# A final initiative, typed by hand (it can be below zero). Only a sanity limit.
Initiative = Annotated[int, Field(ge=-99, le=99)]


class StartCombat(Request):
    pass


class BeginCombat(Request):
    pass


class EndCombat(Request):
    pass


class SetInitiative(Request):
    token_id: TokenId
    initiative: Initiative | None  # None clears it


class MoveInOrder(Request):
    """The DM moves a token past a neighbour with the same initiative."""
    token_id: TokenId
    direction: Literal["up", "down"]


class NextTurn(Request):
    """`from_token_id` is whose turn the client thinks it is (None if nobody's): if someone else
    moved the turn on first, this one is refused instead of skipping a turn."""
    from_token_id: TokenId | None


class PreviousTurn(Request):
    from_token_id: TokenId | None


# --- saved encounters -------------------------------------------------------------------------

class ListEncounters(Request):
    pass


class SaveEncounter(Request):
    """Save the monsters on the board under this name (replacing a saved encounter with the
    same name)."""
    name: Annotated[str, Field(min_length=1, max_length=60)]


class LoadEncounter(Request):
    encounter_id: EncounterId


class DeleteEncounter(Request):
    encounter_id: EncounterId


class ChooseRole(Request):
    """Join the session's cast: as its DM (one per session) or as a player with a character.
    Players give the character's name, max HP and current HP (which can be lower)."""
    role: Literal["dm", "player"]
    name: Annotated[str, Field(min_length=1, max_length=30)] | None = None
    max_hp: MaxHitPoints | None = None
    current_hp: HitPoints | None = None


class AddToken(Request):
    monster_index: Annotated[str, Field(min_length=1, max_length=100)]
    x: Coordinate
    y: Coordinate


class MoveToken(Request):
    token_id: TokenId
    x: Coordinate
    y: Coordinate
    # Which area: the combat board, or the starting area ("bench") above it (see board.py).
    zone: Literal["board", "bench"] = "board"


class RemoveToken(Request):
    token_id: TokenId


class ChangeHp(Request):
    """Damage (negative) or heal (positive) a token. HP stays between 0 and its max."""
    token_id: TokenId
    delta: Annotated[int, Field(ge=-MAX_HP, le=MAX_HP)]


class SetHp(Request):
    """Set a token's HP outright (e.g. after a level-up)."""
    token_id: TokenId
    current: HitPoints
    max: MaxHitPoints
