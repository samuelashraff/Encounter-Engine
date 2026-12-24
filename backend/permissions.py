"""Who may do what with tokens, by role (roles are chosen on joining; see handlers.py).

    DM       adds, moves and removes monsters; moves and removes any token
    player   moves their own token, anywhere (on the board or in the starting area)

Anyone who hasn't chosen a role yet can only watch, so until someone takes the DM role nobody
can touch monsters. Each check returns None if allowed, or the message to reply with.
The frontend mirrors these rules so the board only lets you drag what you may move
(frontend/src/utils/permissions.ts); these checks are the ones that count.
"""

NO_ROLE = "Choose whether you're the DM or a player first."


def may_add_monster(member: dict | None) -> str | None:
    if member is None:
        return NO_ROLE
    return None if member["role"] == "dm" else "Only the DM can add monsters."


def may_move(member: dict | None, token: dict) -> str | None:
    if member is None:
        return NO_ROLE
    if member["role"] == "dm":
        return None
    if token["kind"] == "monster":
        return "Only the DM can move monsters."
    return None if token["owner"] == member["id"] else "You can only move your own token."


def may_remove(member: dict | None) -> str | None:
    if member is None:
        return NO_ROLE
    return None if member["role"] == "dm" else "Only the DM can remove tokens."
