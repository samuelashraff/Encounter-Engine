"""Accounts: password hashing, the password rule, login tokens, and the failed-login limit.

Only DMs need an account (to create sessions and take the DM role); players join as guests.
A logged-in browser holds a random token in an HttpOnly cookie (LOGIN_COOKIE); the database
keeps only its SHA-256 (see store.AccountStore), and the login lasts LOGIN_DAYS, renewed while
it's used.
"""
import hashlib
import re
import secrets
import time
from collections import defaultdict, deque

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from exceptions import TooManyAttemptsException, WeakPasswordException

LOGIN_COOKIE = "ee_login"
LOGIN_DAYS = 30

MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 200  # only a sanity limit: hashing very long input is wasted work

_hasher = PasswordHasher()  # Argon2id with argon2-cffi's recommended parameters
_dummy_hash: str | None = None


def check_password_rules(password: str) -> None:
    """At least 8 characters, including a number. Raises WeakPasswordException otherwise."""
    if len(password) < MIN_PASSWORD_LENGTH or not re.search(r"\d", password):
        raise WeakPasswordException()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    """Whether the password matches. With no hash (no such account, or one without a password)
    a dummy hash is checked anyway, so the answer takes as long and doesn't give that away."""
    global _dummy_hash
    if password_hash is None:
        _dummy_hash = _dummy_hash or _hasher.hash(secrets.token_hex(16))
        password_hash, password = _dummy_hash, password + "-never-matches"
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    """True if the hash used older parameters than today's (then store a fresh one)."""
    return _hasher.check_needs_rehash(password_hash)


def new_login_token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class LoginThrottle:
    """Failed logins per email: after `max_failures` within `window_seconds`, further attempts
    are refused until the oldest failure falls out of the window. Kept in memory, which suits a
    single backend process; with several, it would need to move into the database."""

    def __init__(self, max_failures: int = 5, window_seconds: int = 15 * 60, clock=time.monotonic):
        self._max = max_failures
        self._window = window_seconds
        self._clock = clock
        self._failures: dict[str, deque] = defaultdict(deque)

    def _recent(self, key: str) -> deque:
        failures = self._failures[key]
        while failures and failures[0] <= self._clock() - self._window:
            failures.popleft()
        return failures

    def check(self, key: str) -> None:
        """Raise TooManyAttemptsException if this email has failed too often lately."""
        if len(self._recent(key)) >= self._max:
            raise TooManyAttemptsException()

    def failed(self, key: str) -> None:
        self._recent(key).append(self._clock())

    def succeeded(self, key: str) -> None:
        self._failures.pop(key, None)
