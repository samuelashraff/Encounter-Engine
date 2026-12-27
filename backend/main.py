import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager

import socketio
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

import config
from exceptions import CatalogLoadingException
from handlers import register_handlers
from monsters import MonsterCatalog
from store import CatalogCache, SessionStore

logger = logging.getLogger("uvicorn.error")

# How often expired sessions are removed from the database. (Expired sessions are treated as
# gone straight away; this only reclaims their rows.)
CLEANUP_INTERVAL_SECONDS = 60 * 60


async def remove_expired_sessions(store: SessionStore) -> None:
    while True:
        try:
            if removed := await store.delete_expired():
                logger.info("Removed %d expired session(s)", removed)
        except Exception:  # keep the loop alive if the database is briefly unavailable
            logger.exception("Could not remove expired sessions")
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
    register_handlers(sio, store, catalog)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Load the monster catalog in the background so startup isn't blocked on the D&D API.
        background = [asyncio.create_task(remove_expired_sessions(store))]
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
        allow_methods=["GET"],
        allow_headers=["*"],
    )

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
