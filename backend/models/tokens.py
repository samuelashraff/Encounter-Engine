"""Tokens: monsters and players' characters, on the board or in the starting area (board.py)."""
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from models.base import Coordinate, Request, TokenId, Zone
from models.hit_points import HiddenHitPoints, HitPoints
from models.monsters import Monster, MonsterInfo


# --- kept ----------------------------------------------------------------------------------

class TokenBase(BaseModel):
    """Where a token is: its centre, in grid squares within its zone."""
    id: str
    x: float
    y: float
    zone: Zone = "board"


class MonsterToken(TokenBase):
    kind: Literal["monster"] = "monster"
    monster: Monster  # the catalog entry when it was placed
    number: int | None = None  # "Goblin 2" (combat.free_number); None if placed before numbers
    hp: HitPoints | None = None


class PlayerToken(TokenBase):
    kind: Literal["player"] = "player"
    owner: str  # the member's public id (never their player_id)
    name: str  # the character's
    hp: HitPoints | None = None


# Any token: pydantic tells them apart by `kind`.
Token = Annotated[MonsterToken | PlayerToken, Field(discriminator="kind")]


# --- requests ------------------------------------------------------------------------------

class AddToken(Request):
    """The DM places a monster from the catalog."""
    monster_index: Annotated[str, Field(min_length=1, max_length=100)]
    x: Coordinate
    y: Coordinate


class MoveToken(Request):
    token_id: TokenId
    x: Coordinate
    y: Coordinate
    zone: Zone = "board"


class RemoveToken(Request):
    token_id: TokenId


# --- sent ----------------------------------------------------------------------------------

class TableMonsterToken(TokenBase):
    """A monster token as players see it: nothing about its HP but whether it's down."""
    kind: Literal["monster"] = "monster"
    monster: MonsterInfo
    number: int | None = None
    hp: HiddenHitPoints | None = None


# A token as someone may see it: the DM sees every token whole; players see players' tokens
# whole and monsters' as TableMonsterToken.
SeenToken = MonsterToken | PlayerToken | TableMonsterToken


class TokenMoved(BaseModel):
    """token_moved"""
    token_id: str
    x: float
    y: float
    zone: Zone


class TokenRemoved(BaseModel):
    """token_removed"""
    token_id: str
