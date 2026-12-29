"""Combat and the turn order (the rules are in combat.py at the top level)."""
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from models.base import Request, TokenId
from models.tokens import Token

Phase = Literal["rolling", "running"]
# A final initiative, typed by hand (it can be below zero). Only a sanity limit.
Initiative = Annotated[int, Field(ge=-99, le=99)]


# --- kept ----------------------------------------------------------------------------------

class Combat(BaseModel):
    phase: Phase
    round: int  # 0 until it begins
    turn: str | None = None  # whose turn it is: a token id


class Ranked(BaseModel):
    """A token in the turn order, with its initiative (store.py lists them in turn order)."""
    token_id: str
    initiative: int


class BoardSnapshot(BaseModel):
    """A session's combat (if any), turn order and tokens, read together."""
    combat: Combat | None
    ranked: list[Ranked]
    tokens: list[Token]


# --- requests ------------------------------------------------------------------------------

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


# --- sent ----------------------------------------------------------------------------------

class CombatState(BaseModel):
    """A combat as clients get it (players: without monsters' initiative numbers)."""
    phase: Phase
    round: int
    turn: str | None  # whose turn it is: a token id (None while rolling)
    order: list[str]  # the ids of the tokens that have an initiative, in turn order
    unrolled: list[str]  # the ids of the tokens that don't have one yet
    initiative: dict[str, int]  # token id -> initiative


class CombatChanged(BaseModel):
    """combat_changed: the combat after a change, or None once it has ended."""
    combat: CombatState | None
