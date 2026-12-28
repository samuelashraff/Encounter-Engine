"""Combat: the turn order, and whose turn it is. Plain rules, like board.py: handlers.py runs a
combat and store.py keeps it.

A session has at most one combat, in one of two phases:
    rolling   the DM has started combat; everyone fills in their initiative (the final number,
              typed by hand: the app adds no modifiers, since other rules may change them)
    running   the DM has begun it: turns go round in order, and the round counts up

Every token in the session takes part. The order runs from the highest initiative to the
lowest; for a tie, the DM decides (a tie-break the DM changes by moving an entry up or down),
and after that, whoever was placed first. Tokens without an initiative yet aren't in the order
(they're listed apart, "unrolled") and don't get turns until they have one.

Moving to the next turn skips monsters that are down (0 HP); players at 0 HP still get their
turn (death saves). Going past the last entry starts a new round.

Monsters of the same kind are numbered ("Goblin 1", "Goblin 2") so the order and the board can
tell them apart.
"""


def can_act(token: dict) -> bool:
    """Whether a token in the order gets its turn: anyone but a monster that's down."""
    hp = token.get("hp")
    return not (token["kind"] == "monster" and hp is not None and hp["current"] <= 0)


def step(order: list[dict], current: str | None, round_: int,
         forwards: bool = True) -> tuple[str, int] | None:
    """The turn after (or, going back, before) `current`: (whose turn, which round).

    `order` is the tokens in turn order. Tokens that can't act are skipped; passing the end of
    the order starts the next round (going back past the start returns to the previous one,
    but never before round 1: there it stays put). With no current turn (when combat begins),
    the first token that can act starts round 1. None if nobody can act.
    """
    acting = [t["id"] for t in order if can_act(t)]
    if not acting:
        return None
    ids = [t["id"] for t in order]
    if current not in ids:
        return acting[0], max(round_, 1)
    here = ids.index(current)
    for distance in range(1, len(ids) + 1):
        position = here + distance if forwards else here - distance
        token = order[position % len(ids)]
        if not can_act(token):
            continue
        wrapped = position >= len(ids) if forwards else position < 0
        new_round = round_ + (0 if not wrapped else 1 if forwards else -1)
        if new_round < 1:
            return current, round_  # already at the very first turn
        return token["id"], new_round
    return None


def free_number(tokens: list[dict], monster_index: str) -> int:
    """The number for a new monster of this kind: the lowest one no monster of its kind has."""
    taken = {t.get("number") for t in tokens
             if t["kind"] == "monster" and t["monster"].get("index") == monster_index}
    number = 1
    while number in taken:
        number += 1
    return number


def in_order(ranked: list[tuple[str, int]], tokens: list[dict]) -> list[dict]:
    """The tokens that have an initiative, in turn order (what step() takes). `ranked` is
    (token id, initiative) in turn order, as the store keeps it."""
    by_id = {t["id"]: t for t in tokens}
    return [by_id[token_id] for token_id, _ in ranked if token_id in by_id]


def describe(combat: dict | None, ranked: list[tuple[str, int]], tokens: list[dict]) -> dict | None:
    """The combat as the DM sees it (handlers.py hides monsters' numbers from players), or None:
        phase       "rolling" or "running"
        round       0 while rolling, then 1, 2, ...
        turn        whose turn it is: a token id (None while rolling)
        order       the ids of the tokens that have an initiative, in turn order
        unrolled    the ids of the tokens that don't have one yet
        initiative  {token id: initiative}
    """
    if combat is None:
        return None
    ordered = [token_id for token_id, _ in ranked]
    has_initiative = set(ordered)
    return {
        "phase": combat["phase"],
        "round": combat["round"],
        "turn": combat["turn"],
        "order": ordered,
        "unrolled": [t["id"] for t in tokens if t["id"] not in has_initiative],
        "initiative": dict(ranked),
    }
