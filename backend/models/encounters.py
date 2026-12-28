"""DMs' saved encounters: the monsters on a board, kept in their account."""
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, Field

from models.base import EncounterId, Request
from models.monsters import Monster


# --- kept ----------------------------------------------------------------------------------

class SavedMonster(BaseModel):
    """A monster in a saved encounter: what it is, where it stands, and its max HP."""
    monster: Monster
    x: float
    y: float
    hp_max: int | None = None


class Encounter(BaseModel):
    id: str
    name: str
    monsters: list[SavedMonster]


# --- requests ------------------------------------------------------------------------------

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


# --- sent ----------------------------------------------------------------------------------

class EncounterSummary(BaseModel):
    """A saved encounter, without its monsters."""
    id: str
    name: str
    monster_count: int
    updated_at: datetime


class SavedEncounter(BaseModel):
    """The reply to save_encounter: what was saved, and whether it replaced one of the same name."""
    encounter: EncounterSummary
    replaced: bool
