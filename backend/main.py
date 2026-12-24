import asyncio
import logging
from contextlib import asynccontextmanager

import socketio
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from redis import asyncio as aioredis
from redis.exceptions import RedisError

import config
from exceptions import CatalogLoadingException
from handlers import register_handlers
from monsters import MonsterCatalog
from store import SessionStore

logger = logging.getLogger("uvicorn.error")


def create_app(redis=None, catalog: MonsterCatalog | None = None):
    """Build the ASGI app (FastAPI wrapped in Socket.IO). Tests pass a fake Redis and catalog."""
    owns_redis = redis is None
    if redis is None:
        redis = aioredis.from_url(config.REDIS_URL, decode_responses=True)
    if catalog is None:
        catalog = MonsterCatalog(redis)

    sio = socketio.AsyncServer(async_mode='asgi', cors_allowed_origins=config.ALLOWED_ORIGINS)
    store = SessionStore(redis, ttl_seconds=config.SESSION_TTL_SECONDS)
    register_handlers(sio, store, catalog)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # No sockets survive a restart, so any recorded presence is stale. Clients rejoin as they
        # reconnect. Don't fail startup if Redis isn't up yet (compose may start us first).
        try:
            await store.clear_presence()
        except RedisError as exc:
            logger.warning("Could not clear stale presence at startup: %s", exc)

        # Load the monster catalog in the background so startup isn't blocked on the D&D API.
        loader = None if catalog.ready else asyncio.create_task(catalog.load_until_ready())
        yield
        if loader is not None:
            loader.cancel()
        if owns_redis:
            await redis.aclose()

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
