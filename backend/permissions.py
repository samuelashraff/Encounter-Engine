"""Who may do what with tokens, by role (roles are chosen on joining; see handlers.py).

    DM       adds, moves and removes monsters; moves and removes any token; changes anyone's HP;
             saves the board's monsters as an encounter, and loads saved encounters onto it;
             runs combat (starts, begins and ends it, moves turns on, orders ties) and sets
             anyone's initiative
    player   moves their own token, anywhere (on the board or in the starting area), and
             changes their own HP; sets their own initiative, and ends their own turn

Anyone who hasn't chosen a role yet can only watch, so until someone takes the DM role nobody
can touch monsters. Each check raises a PermissionDeniedException (exceptions.py) if the action
isn't allowed. The frontend mirrors these rules so the board only lets you drag what you may move
(frontend/src/utils/permissions.ts); these checks are the ones that count.
"""
from exceptions import (NoRoleException, OnlyDmAddsMonstersException,
                        OnlyDmEditsMonsterHpException, OnlyDmMovesMonstersException,
                        OnlyDmRemovesTokensException, OnlyDmRunsCombatException,
                        OnlyDmUsesEncountersException, NotYourTurnException,
                        OwnHpOnlyException, OwnInitiativeOnlyException, OwnTokenOnlyException)
from models.sessions import Member
from models.tokens import MonsterToken, PlayerToken, Token


def require_role(member: Member | None) -> Member:
    """The member, if they've chosen a role."""
    if member is None:
        raise NoRoleException()
    return member


def require_can_add_monster(member: Member | None) -> None:
    if require_role(member).role != "dm":
        raise OnlyDmAddsMonstersException()


def require_can_move(member: Member | None, token: Token) -> None:
    member = require_role(member)
    if member.role == "dm":
        return
    if isinstance(token, MonsterToken):
        raise OnlyDmMovesMonstersException()
    if token.owner != member.id:
        raise OwnTokenOnlyException()


def require_can_remove(member: Member | None) -> None:
    if require_role(member).role != "dm":
        raise OnlyDmRemovesTokensException()


def require_can_edit_hp(member: Member | None, token: Token) -> None:
    member = require_role(member)
    if member.role == "dm":
        return
    if isinstance(token, MonsterToken):
        raise OnlyDmEditsMonsterHpException()
    if token.owner != member.id:
        raise OwnHpOnlyException()


def require_can_use_encounters(member: Member | None) -> None:
    """Saving the board as an encounter, or loading one onto it."""
    if require_role(member).role != "dm":
        raise OnlyDmUsesEncountersException()


def require_can_run_combat(member: Member | None) -> None:
    if require_role(member).role != "dm":
        raise OnlyDmRunsCombatException()


def require_can_set_initiative(member: Member | None, token: Token) -> None:
    member = require_role(member)
    if member.role == "dm":
        return
    if not isinstance(token, PlayerToken) or token.owner != member.id:
        raise OwnInitiativeOnlyException()


def require_can_end_turn(member: Member | None, token: Token | None) -> None:
    """Moving on to the next turn: the DM, or the player whose turn it is (`token`)."""
    member = require_role(member)
    if member.role == "dm":
        return
    if not isinstance(token, PlayerToken) or token.owner != member.id:
        raise NotYourTurnException()
