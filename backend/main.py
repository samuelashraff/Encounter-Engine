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

sio = socketio.AsyncServer(async_mode='asgi', cors_allowed_origins=config.ALLOWED_ORIGINS)


@asynccontextmanager
async def lifespan(app: FastAPI):
    redis = aioredis.from_url(config.REDIS_URL, decode_responses=True)
    register_handlers(sio, redis)

    # Load the monster catalog in the background so startup isn't blocked on the D&D API.
    app.state.catalog = MonsterCatalog(redis)
    catalog_loader = asyncio.create_task(app.state.catalog.load_until_ready())

    yield

    catalog_loader.cancel()
    await redis.aclose()


app = FastAPI(lifespan=lifespan)
socket_app = socketio.ASGIApp(sio, other_asgi_app=app)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.ALLOWED_ORIGINS,
    allow_methods=["GET"],
    allow_headers=["*"],
)


@app.get("/monsters")
async def get_monsters():
    catalog: MonsterCatalog = app.state.catalog
    if not catalog.ready:
        return JSONResponse(
            {"detail": "Monster catalog is still loading"},
            status_code=503,
            headers={"Retry-After": "2"},
        )
    return catalog.monsters
