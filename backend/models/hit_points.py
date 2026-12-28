"""Hit points: a token's current and max HP, and changing them."""
from typing import Annotated

from pydantic import BaseModel, Field

from models.base import Request, TokenId

# The upper limit is only a sanity check (the Tarrasque has 676).
MAX_HP = 9999
CurrentHp = Annotated[int, Field(ge=0, le=MAX_HP)]
MaxHp = Annotated[int, Field(ge=1, le=MAX_HP)]


# --- kept ----------------------------------------------------------------------------------

class HitPoints(BaseModel):
    current: int  # between 0 and max
    max: int


# --- requests ------------------------------------------------------------------------------

class ChangeHp(Request):
    """Damage (negative) or heal (positive) a token. HP stays between 0 and its max."""
    token_id: TokenId
    delta: Annotated[int, Field(ge=-MAX_HP, le=MAX_HP)]


class SetHp(Request):
    """Set a token's HP outright (e.g. after a level-up)."""
    token_id: TokenId
    current: CurrentHp
    max: MaxHp


# --- sent ----------------------------------------------------------------------------------

class HiddenHitPoints(BaseModel):
    """A monster's HP as players see it: only whether it's down."""
    down: bool


class HpChanged(BaseModel):
    """hp_changed: a token's HP, as the room it's sent to may see it."""
    token_id: str
    hp: HitPoints | HiddenHitPoints | None
