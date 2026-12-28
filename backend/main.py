import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager

import socketio
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

import config
from auth import LoginThrottle
from auth_routes import auth_router
from exceptions import AppException, CatalogLoadingException, InvalidRequestException
from handlers import register_handlers
from monsters import MonsterCatalog
from store import AccountStore, CatalogCache, EncounterStore, SessionStore

logger = logging.getLogger("uvicorn.error")

# How often expired sessions and logins are removed from the database. (Both are treated as
# gone as soon as they expire; this only reclaims their rows.)
CLEANUP_INTERVAL_SECONDS = 60 * 60


async def remove_expired(store: SessionStore, accounts: AccountStore) -> None:
    while True:
        try:
            if removed := await store.delete_expired():
                logger.info("Removed %d expired session(s)", removed)
            await accounts.delete_expired_logins()
        except Exception:  # keep the loop alive if the database is briefly unavailable
            logger.exception("Could not remove expired sessions or logins")
        await asyncio.sleep(CLEANUP_INTERVAL_SECONDS)


def create_app(engine: AsyncEngine | None = None, catalog: MonsterCatalog | None = None):
    """Build the ASGI app (FastAPI wrapped in Socket.IO). Tests pass their own database engine
    and catalog. The database must already be migrated (`alembic upgrade head`)."""
    owns_engine = engine is None
    if engine is None:
        engine = create_async_engine(config.DATABASE_URL, pool_pre_ping=True)
    if catalog is None:
        catalog = MonsterCatalog(CatalogCache(engine))

    sio = socketio.AsyncServer(async_mode='asgi', cors_allowed_origins=config.ALLOWED_ORIGINS)
    store = SessionStore(engine, ttl_seconds=config.SESSION_TTL_SECONDS)
    accounts = AccountStore(engine)
    register_handlers(sio, store, catalog, accounts, EncounterStore(engine))

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Load the monster catalog in the background so startup isn't blocked on the D&D API.
        background = [asyncio.create_task(remove_expired(store, accounts))]
        if not catalog.ready:
            background.append(asyncio.create_task(catalog.load_until_ready()))
        yield
        for task in background:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        if owns_engine:
            await engine.dispose()

    app = FastAPI(lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.ALLOWED_ORIGINS,
        allow_credentials=True,  # the login cookie
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )
    app.include_router(auth_router(accounts, LoginThrottle()))

    # Errors over HTTP have the same body as socket errors: {"error": {"code", "detail"?}}.
    @app.exception_handler(AppException)
    async def app_exception(request: Request, exc: AppException):
        return JSONResponse({"error": exc.to_reply()["error"]}, status_code=exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request: Request, exc: RequestValidationError):
        first = exc.errors()[0]
        field = ".".join(str(part) for part in first["loc"] if part != "body") or "request"
        return await app_exception(request, InvalidRequestException(f"{field}: {first['msg']}"))

    @app.exception_handler(Exception)
    async def unexpected(request: Request, exc: Exception):
        logger.exception("Error handling %s %s", request.method, request.url.path)
        return JSONResponse({"error": {"code": AppException.code}}, status_code=500)

    @app.get("/monsters")
    async def get_monsters():
        if not catalog.ready:
            return JSONResponse(
                {"error": {"code": CatalogLoadingException.code}},
                status_code=503,
                headers={"Retry-After": "2"},
            )
        return catalog.monsters

    return socketio.ASGIApp(sio, other_asgi_app=app)


socket_app = create_app()
