"""Accounts (only DMs need one) and logging in. The endpoints are in auth_routes.py."""
from typing import Annotated

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints

from auth import MAX_PASSWORD_LENGTH


# --- kept, and sent ---------------------------------------------------------------------------

class User(BaseModel):
    id: str
    email: str
    display_name: str


# --- kept ----------------------------------------------------------------------------------

class Account(BaseModel):
    """An account as logging in needs it."""
    user: User
    password_hash: str | None  # Argon2


class FoundLogin(BaseModel):
    """Whose a login cookie is, and whether the login was just extended (then the cookie should
    be renewed too)."""
    user: User
    renewed: bool


# --- requests (HTTP request bodies) ------------------------------------------------------------

class AccountRequest(BaseModel):
    """Like models.base.Request, but without trimming whitespace: a password must stay exactly
    as typed."""
    model_config = ConfigDict(extra="forbid")


Password = Annotated[str, Field(min_length=1, max_length=MAX_PASSWORD_LENGTH)]
DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


class SignUp(AccountRequest):
    email: EmailStr
    password: Password  # the rule itself (8+ characters, a number) is auth.check_password_rules
    display_name: DisplayName


class LogIn(AccountRequest):
    email: EmailStr
    password: Password
