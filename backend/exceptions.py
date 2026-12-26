"""The errors the server reports to clients.

Raise an AppException subclass anywhere while handling a request. The event wrapper in
handlers.py replies with it as {"ok": False, "error": {"code": ..., "detail": ...}}:

    code     a stable identifier. The frontend turns it into wording for the user
             (frontend/src/utils/errors.ts) and can react to specific errors. Never rename one
             without updating the frontend; add new ones to both places.
    detail   optional extra information for developers (e.g. which field failed validation).
             Not meant to be shown to users.

Anything else that goes wrong is logged and reported as "internal_error".
"""


class AppException(Exception):
    code = "internal_error"

    def __init__(self, detail: str | None = None):
        super().__init__(detail or self.code)
        self.detail = detail

    def to_reply(self) -> dict:
        error = {"code": self.code}
        if self.detail:
            error["detail"] = self.detail
        return {"ok": False, "error": error}


class InvalidRequestException(AppException):
    """The message didn't match its expected shape (see models.py)."""
    code = "invalid_request"


# --- sessions -------------------------------------------------------------------------------

class SessionNotFoundException(AppException):
    """No session has that code (it never existed, or it expired)."""
    code = "session_not_found"


class SessionExpiredException(AppException):
    """The session this socket was in has expired."""
    code = "session_expired"


class NotInSessionException(AppException):
    code = "not_in_session"


# --- roles ----------------------------------------------------------------------------------

class DmTakenException(AppException):
    code = "dm_taken"


class NameRequiredException(AppException):
    """Players need a character name."""
    code = "name_required"


class HpRequiredException(AppException):
    """Players need their character's max and current HP."""
    code = "hp_required"


# --- permissions (see permissions.py) ---------------------------------------------------------

class PermissionDeniedException(AppException):
    """Base for "your role doesn't allow that"."""


class NoRoleException(PermissionDeniedException):
    code = "no_role"


class OnlyDmAddsMonstersException(PermissionDeniedException):
    code = "only_dm_adds_monsters"


class OnlyDmMovesMonstersException(PermissionDeniedException):
    code = "only_dm_moves_monsters"


class OwnTokenOnlyException(PermissionDeniedException):
    code = "own_token_only"


class OnlyDmRemovesTokensException(PermissionDeniedException):
    code = "only_dm_removes_tokens"


class OnlyDmEditsMonsterHpException(PermissionDeniedException):
    code = "only_dm_edits_monster_hp"


class OwnHpOnlyException(PermissionDeniedException):
    code = "own_hp_only"


# --- the board ------------------------------------------------------------------------------

class OffBoardException(AppException):
    code = "off_board"


class SpaceTakenException(AppException):
    code = "space_taken"


class StartingAreaIsForPlayersException(AppException):
    code = "starting_area_players_only"


class TokenNotFoundException(AppException):
    code = "token_not_found"


# --- hit points -----------------------------------------------------------------------------

class HpOutOfRangeException(AppException):
    """Current HP must be between 0 and max HP."""
    code = "hp_out_of_range"


class HpNotSetException(AppException):
    """The token has no HP to change yet (set it first)."""
    code = "hp_not_set"


# --- monsters -------------------------------------------------------------------------------

class UnknownMonsterException(AppException):
    code = "unknown_monster"


class CatalogLoadingException(AppException):
    code = "catalog_loading"
