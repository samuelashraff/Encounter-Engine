"""The errors the server reports to clients.

Raise an AppException subclass anywhere while handling a request. The event wrapper in
handlers.py replies with it as {"ok": False, "error": {"code": ..., "detail": ...}}:

    code     a stable identifier. The frontend turns it into wording for the user
             (frontend/src/utils/errors.ts) and can react to specific errors. Never rename one
             without updating the frontend; add new ones to both places.
    detail   optional extra information for developers (e.g. which field failed validation).
             Not meant to be shown to users.

Anything else that goes wrong is logged and reported as "internal_error".

Over HTTP (the account endpoints), the same body comes with the class's `status_code`.
"""


class AppException(Exception):
    code = "internal_error"
    # Over HTTP: these are the client's to fix unless a class says otherwise. (Unexpected
    # failures are reported as internal_error with 500 by main.py, not through this.)
    status_code = 400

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
    status_code = 400


# --- sessions -------------------------------------------------------------------------------

class SessionNotFoundException(AppException):
    """No session has that code (it never existed, or it expired)."""
    code = "session_not_found"
    status_code = 404


class SessionExpiredException(AppException):
    """The session this socket was in has expired."""
    code = "session_expired"


class NotInSessionException(AppException):
    code = "not_in_session"


class NotSessionOwnerException(AppException):
    """Only the account that created a session may delete it."""
    code = "not_session_owner"
    status_code = 403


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
    status_code = 403


class NoRoleException(PermissionDeniedException):
    code = "no_role"


class LoginRequiredException(PermissionDeniedException):
    """Creating a session, or being its DM, needs an account."""
    code = "login_required"
    status_code = 401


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


class OnlyDmUsesEncountersException(PermissionDeniedException):
    """Saving the board as an encounter, or loading one onto it, is the DM's job."""
    code = "only_dm_encounters"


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
    status_code = 503


# --- saved encounters -----------------------------------------------------------------------

class EncounterNotFoundException(AppException):
    """No saved encounter with that id in this account (or it was just deleted)."""
    code = "encounter_not_found"
    status_code = 404


class NothingToSaveException(AppException):
    """There are no monsters on the board to save as an encounter."""
    code = "nothing_to_save"


# --- accounts -------------------------------------------------------------------------------

class EmailTakenException(AppException):
    code = "email_taken"
    status_code = 409


class InvalidCredentialsException(AppException):
    """Wrong email or password (deliberately not saying which)."""
    code = "invalid_credentials"
    status_code = 401


class WeakPasswordException(AppException):
    """Passwords need at least 8 characters, including a number."""
    code = "weak_password"
    status_code = 400


class TooManyAttemptsException(AppException):
    """Too many failed logins for this email recently; try again later."""
    code = "too_many_attempts"
    status_code = 429
