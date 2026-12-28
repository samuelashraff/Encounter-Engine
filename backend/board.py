"""Board geometry: where tokens may go and whether they collide.

A session has two areas ("zones") that tokens live in:
    board   the combat board, `cols` x `rows` grid squares
    bench   the starting area: one row of BENCH_SLOTS slots where new player tokens wait
            before the DM moves them onto the board. Only player tokens may be in it.

Positions are a token's centre, in squares, measured within its zone. A token covers a square
block of squares as wide as its creature's size (player tokens: one). Tokens in the same zone
can't share squares; touching along an edge or at a corner is fine.

The frontend applies the same rules for instant feedback (frontend/src/utils/boardGeometry.ts),
but the server's checks here have the final say.
"""
from models.sessions import Session
from models.tokens import MonsterToken, Token
from monsters import footprint_squares

BENCH_SLOTS = 7  # keep in step with BENCH_SLOTS in boardGeometry.ts
ZONES = ("board", "bench")


def zone_size(session: Session, zone: str) -> tuple[int, int]:
    """(columns, rows) of a zone."""
    return (session.cols, session.rows) if zone == "board" else (BENCH_SLOTS, 1)


def in_zone(session: Session, zone: str, x: float, y: float) -> bool:
    """Whether a centre position lies within the zone (edges included)."""
    cols, rows = zone_size(session, zone)
    return 0 <= x <= cols and 0 <= y <= rows


def token_squares(token: Token) -> int:
    """How many squares wide (and tall) a token is."""
    return footprint_squares(token.monster) if isinstance(token, MonsterToken) else 1


def overlaps(a: tuple[float, float, int], b: tuple[float, float, int]) -> bool:
    """Whether two tokens, each (centre x, centre y, width in squares), cover a common square."""
    (ax, ay, a_squares), (bx, by, b_squares) = a, b
    reach = (a_squares + b_squares) / 2 - 1e-9  # tolerance for float rounding
    return abs(ax - bx) < reach and abs(ay - by) < reach


def is_free(tokens: list[Token], zone: str, x: float, y: float, squares: int,
            ignore_id: str | None = None) -> bool:
    """Whether a token `squares` wide centred at (x, y) in `zone` would overlap none of the
    tokens there (other than `ignore_id`, i.e. the token being moved)."""
    return not any(
        other.id != ignore_id and other.zone == zone
        and overlaps((x, y, squares), (other.x, other.y, token_squares(other)))
        for other in tokens)


def spot_for_new_player(tokens: list[Token], session: Session) -> tuple[str, float, float] | None:
    """Where a new player token goes: the first free slot of the starting area, or if that's
    full, the first free square from the board's left edge. None if there's no room at all."""
    for slot in range(BENCH_SLOTS):
        if is_free(tokens, "bench", slot + 0.5, 0.5, 1):
            return "bench", slot + 0.5, 0.5
    for col in range(session.cols):
        for row in range(session.rows):
            if is_free(tokens, "board", col + 0.5, row + 0.5, 1):
                return "board", col + 0.5, row + 0.5
    return None
