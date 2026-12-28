"""Monsters from the catalog (the D&D API; see monsters.py at the top level)."""
from pydantic import BaseModel


# --- kept, and sent ---------------------------------------------------------------------------

class MonsterInfo(BaseModel):
    """What anyone may see of a monster. Players get only this: no HP."""
    index: str  # the D&D API's id, e.g. "goblin"
    name: str
    image: str | None = None  # a path on the D&D API's server
    type: str | None = None  # e.g. "humanoid"
    cr: int | float | None = None  # challenge rating, e.g. 0.25
    size: str = "medium"  # tiny ... gargantuan (monsters.SIZES)


class Monster(MonsterInfo):
    """A monster as the DM sees it (and as the catalog keeps it)."""
    hp: int | None = None  # its hit points (their maximum)
