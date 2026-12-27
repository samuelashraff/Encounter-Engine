"""HTTP endpoints for accounts (see auth.py): sign up, log in, log out, and who am I.

    POST /auth/signup  {email, password, display_name}  -> 201 {user}, and logs this browser in
    POST /auth/login   {email, password}                -> {user}, and logs this browser in
    POST /auth/logout                                   -> {user: null}
    GET  /auth/me                                       -> {user} or {user: null}

`user` is {id, email, display_name}. Logging in sets the HttpOnly login cookie, which the
browser then sends with these requests and when it opens its socket. Failures reply
{"error": {"code": ...}} with a status code, like socket errors (exceptions.py).
"""
import asyncio

from fastapi import APIRouter, Request, Response

import config
from auth import (LOGIN_COOKIE, LOGIN_DAYS, LoginThrottle, check_password_rules, hash_password, needs_rehash,
                  verify_password)
from exceptions import InvalidCredentialsException
from models import LogIn, SignUp
from store import AccountStore


def set_login_cookie(response: Response, token: str) -> None:
    response.set_cookie(LOGIN_COOKIE, token, max_age=LOGIN_DAYS * 24 * 60 * 60, path="/",
                        httponly=True, samesite="lax", secure=config.COOKIE_SECURE)


def clear_login_cookie(response: Response) -> None:
    response.delete_cookie(LOGIN_COOKIE, path="/", httponly=True, samesite="lax", secure=config.COOKIE_SECURE)


def auth_router(accounts: AccountStore, throttle: LoginThrottle) -> APIRouter:
    router = APIRouter(prefix="/auth")

    @router.post("/signup", status_code=201)
    async def sign_up(body: SignUp, response: Response):
        check_password_rules(body.password)
        # Hashing is deliberately slow: do it off the event loop so other requests carry on.
        password_hash = await asyncio.to_thread(hash_password, body.password)
        user = await accounts.create_user(body.email, body.display_name, password_hash)
        set_login_cookie(response, await accounts.create_login(user["id"]))
        return {"user": user}

    @router.post("/login")
    async def log_in(body: LogIn, response: Response):
        key = body.email.lower()
        throttle.check(key)
        account = await accounts.find_by_email(body.email)
        password_hash = account["password_hash"] if account else None
        if not await asyncio.to_thread(verify_password, password_hash, body.password):
            throttle.failed(key)
            raise InvalidCredentialsException()
        throttle.succeeded(key)
        if needs_rehash(password_hash):
            await accounts.set_password_hash(account["id"], await asyncio.to_thread(hash_password, body.password))
        set_login_cookie(response, await accounts.create_login(account["id"]))
        return {"user": {key: account[key] for key in ("id", "email", "display_name")}}

    @router.post("/logout")
    async def log_out(request: Request, response: Response):
        if token := request.cookies.get(LOGIN_COOKIE):
            await accounts.delete_login(token)
        clear_login_cookie(response)
        return {"user": None}

    @router.get("/me")
    async def me(request: Request, response: Response):
        token = request.cookies.get(LOGIN_COOKIE)
        found = await accounts.user_for_login(token) if token else None
        if found is None:
            if token:  # expired or unknown: drop it
                clear_login_cookie(response)
            return {"user": None}
        user, renewed = found
        if renewed:  # the login was extended: give the cookie the same new lifetime
            set_login_cookie(response, token)
        return {"user": user}

    return router
