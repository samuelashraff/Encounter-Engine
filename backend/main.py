import asyncio
from contextlib import asynccontextmanager

import socketio
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from redis import asyncio as aioredis

import config
from handlers import register_handlers
from monsters import MonsterCatalog
from store import SessionStore


def create_app(redis=None, catalog: MonsterCatalog | None = None):
    """Build the ASGI app (FastAPI wrapped in Socket.IO). Tests pass a fake Redis and catalog."""
    owns_redis = redis is None
    if redis is None:
        redis = aioredis.from_url(config.REDIS_URL, decode_responses=True)
    if catalog is None:
        catalog = MonsterCatalog(redis)

    sio = socketio.AsyncServer(async_mode='asgi', cors_allowed_origins=config.ALLOWED_ORIGINS)
    register_handlers(sio, SessionStore(redis), catalog)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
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
                {"detail": "Monster catalog is still loading"},
                status_code=503,
                headers={"Retry-After": "2"},
            )
        return catalog.monsters

    return socketio.ASGIApp(sio, other_asgi_app=app)


socket_app = create_app()
