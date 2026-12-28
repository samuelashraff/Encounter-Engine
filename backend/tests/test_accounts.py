"""Accounts: signing up, logging in and out, the password rule, the failed-login limit, how long a
login lasts, and what sockets may do with and without one (only DMs need an account)."""
import httpx
import pytest
from sqlalchemy import text

from auth import LoginThrottle, check_password_rules
from exceptions import TooManyAttemptsException, WeakPasswordException
from models.accounts import FoundLogin
from store import AccountStore
from tests.helpers import PASSWORD, PLAYER_HP, error


@pytest.fixture
async def client(server_url):
    """A browser talking to the account endpoints (it keeps cookies between requests)."""
    async with httpx.AsyncClient(base_url=server_url) as client:
        yield client


async def sign_up(client, email="mira@example.com", password=PASSWORD, display_name="Mira"):
    return await client.post("/auth/signup", json={"email": email, "password": password, "display_name": display_name})


async def log_in(client, email="mira@example.com", password=PASSWORD):
    return await client.post("/auth/login", json={"email": email, "password": password})


def code_of(response) -> str:
    return response.json()["error"]["code"]


# --- signing up, logging in and out ---------------------------------------------------------

async def test_signing_up_logs_you_in_with_a_safe_cookie(client):
    response = await sign_up(client, display_name="  Mira  ")
    assert response.status_code == 201
    user = response.json()["user"]
    assert user["email"] == "mira@example.com" and user["display_name"] == "Mira"

    cookie = response.headers["set-cookie"].lower()
    for attribute in ("ee_login=", "httponly", "samesite=lax", "max-age=2592000", "path=/"):
        assert attribute in cookie  # 30 days; not readable by page scripts
    assert "secure" not in cookie   # only once served over https (COOKIE_SECURE)

    assert (await client.get("/auth/me")).json() == {"user": user}


async def test_logging_out_and_back_in(client):
    user = (await sign_up(client)).json()["user"]

    assert (await client.post("/auth/logout")).json() == {"user": None}
    assert (await client.get("/auth/me")).json() == {"user": None}

    response = await log_in(client, email="MIRA@example.com")  # emails aren't case-sensitive
    assert response.status_code == 200 and response.json()["user"] == user
    assert (await client.get("/auth/me")).json() == {"user": user}


async def test_an_email_can_only_have_one_account(client):
    await sign_up(client)
    response = await sign_up(client, email="Mira@Example.com")
    assert (response.status_code, code_of(response)) == (409, "email_taken")


@pytest.mark.parametrize("password", ["short1", "no-numbers-here"])
async def test_passwords_need_8_characters_and_a_number(client, password):
    response = await sign_up(client, password=password)
    assert (response.status_code, code_of(response)) == (400, "weak_password")


def test_the_password_rule():
    check_password_rules("longenough1")
    check_password_rules("12345678")
    for weak in ("1234567", "abcdefgh", ""):
        with pytest.raises(WeakPasswordException):
            check_password_rules(weak)


async def test_invalid_details_are_rejected(client):
    response = await sign_up(client, email="not-an-email")
    assert (response.status_code, code_of(response)) == (400, "invalid_request")
    assert response.json()["error"]["detail"].startswith("email:")
    response = await sign_up(client, display_name="   ")
    assert code_of(response) == "invalid_request"


async def test_wrong_password_and_unknown_email_look_the_same(client):
    await sign_up(client)
    wrong = await log_in(client, password="not-it-123")
    unknown = await log_in(client, email="nobody@example.com")
    assert (wrong.status_code, code_of(wrong)) == (unknown.status_code, code_of(unknown)) == (401, "invalid_credentials")


async def test_passwords_are_used_exactly_as_typed(client):
    await sign_up(client, password=" spaced out 1 ")
    assert (await log_in(client, password="spaced out 1")).status_code == 401
    assert (await log_in(client, password=" spaced out 1 ")).status_code == 200


async def test_too_many_failed_logins_lock_the_email_for_a_while(client):
    await sign_up(client)
    for _ in range(5):
        assert (await log_in(client, password="guess-123")).status_code == 401
    response = await log_in(client)  # even the right password, for now
    assert (response.status_code, code_of(response)) == (429, "too_many_attempts")


def test_the_failed_login_limit_wears_off():
    now = [0.0]
    throttle = LoginThrottle(max_failures=2, window_seconds=60, clock=lambda: now[0])
    throttle.failed("mira")
    throttle.failed("mira")
    with pytest.raises(TooManyAttemptsException):
        throttle.check("mira")
    throttle.check("someone-else")  # per email
    now[0] = 61
    throttle.check("mira")          # the window has passed
    throttle.failed("mira")
    throttle.succeeded("mira")      # a successful login clears the count
    throttle.failed("mira")
    throttle.check("mira")


# --- how long a login lasts ------------------------------------------------------------------

async def test_logins_last_30_days_renewed_at_most_daily_while_used(engine):
    accounts = AccountStore(engine)
    user = await accounts.create_user("mira@example.com", "Mira", None)
    token = await accounts.create_login(user.id)

    assert await accounts.user_for_login(token) == FoundLogin(user=user, renewed=False)  # fresh: nothing to renew

    async def expires_in(days: float):
        async with engine.begin() as conn:
            await conn.execute(text("UPDATE auth_sessions SET expires_at = now() + make_interval(secs => :s)"),
                               {"s": days * 24 * 60 * 60})

    await expires_in(10)                                           # used again weeks later...
    assert await accounts.user_for_login(token) == FoundLogin(user=user, renewed=True)   # ...renewed to 30 days
    assert await accounts.user_for_login(token) == FoundLogin(user=user, renewed=False)  # only once a day

    await expires_in(-0.001)
    assert await accounts.user_for_login(token) is None            # expired
    assert await accounts.delete_expired_logins() == 1
    assert await accounts.user_for_login("made-up") is None


# --- what sockets may do with and without an account --------------------------------------------

async def test_creating_a_session_needs_an_account(new_player, engine):
    guest = await new_player()
    assert await guest.call("create_session", {"title": "Ambush"}) == error("login_required")

    dm = await new_player(account=True)
    code = await dm.create()
    async with engine.connect() as conn:
        owner = await conn.scalar(text("SELECT owner_user_id FROM sessions WHERE code = :code"), {"code": code})
    assert str(owner) == dm.user["id"]  # the creator owns it


async def test_only_logged_in_people_can_be_the_dm_but_guests_can_play(new_player):
    dm = await new_player(account=True)
    code = await dm.create()
    guest = await new_player()
    await guest.join(code)

    assert await guest.call("choose_role", {"role": "dm"}) == error("login_required")
    assert (await guest.call("choose_role", {"role": "player", "name": "Thorin", **PLAYER_HP}))["ok"]


async def test_the_dm_role_follows_the_account_to_another_device(new_player):
    laptop = await new_player(account=True)
    code = await laptop.create_as_dm()

    # The same account on another device (a different browser, so a different player_id).
    other_device = await new_player(login_token=laptop.login_token)
    state = await other_device.join(code)
    assert state["you"]["role"] == "dm"

    await laptop.sio.disconnect()
    update = await other_device.wait_for("players_changed")
    assert update["players"][0]["role"] == "dm" and update["players"][0]["online"]  # still here


async def test_an_unknown_login_cookie_just_means_a_guest(new_player):
    stranger = await new_player(login_token="not-a-real-token")
    assert await stranger.call("create_session", {"title": "Ambush"}) == error("login_required")
