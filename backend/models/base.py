"""The base for requests, and field types several models share."""
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field


class Request(BaseModel):
    """A message a client sends: unknown fields are refused, and text is trimmed."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


# Every row's id is a lowercase UUID (see db.py).
UuidString = Annotated[str, Field(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")]
TokenId = UuidString
EncounterId = UuidString
# The UUID a player's browser generates once and keeps, so they survive reloads.
PlayerId = UuidString
# Clients never see a session's id: they know it by its code, the 8 hex characters players
# type and share.
SessionCode = Annotated[str, Field(pattern=r"^[0-9a-f]{8}$")]

# Positions are in grid squares and mark a token's centre. This is only a sanity limit; the
# handlers also check positions against the session's actual board size.
MAX_BOARD_SQUARES = 500
Coordinate = Annotated[float, Field(ge=0, le=MAX_BOARD_SQUARES, allow_inf_nan=False)]

Zone = Literal["board", "bench"]  # the combat board, or the starting area above it (board.py)
Role = Literal["dm", "player"]
