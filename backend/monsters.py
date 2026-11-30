"""Monster catalog: fetched once from the D&D 5e API, cached in Redis, served from memory."""
import asyncio
import json
import logging

import httpx
from redis.exceptions import RedisError

# Reuse uvicorn's logger so messages show up in the server output.
logger = logging.getLogger("uvicorn.error")

GRAPHQL_URL = "https://www.dnd5eapi.co/graphql/2014"
# One request returns every monster (334 in the 2014 SRD) with the fields we need.
QUERY = "{ monsters(limit: 1000) { index name image hit_points type challenge_rating } }"
CACHE_KEY = "catalog:monsters"
CACHE_TTL_SECONDS = 7 * 24 * 60 * 60
FETCH_TIMEOUT_SECONDS = 15
RETRY_DELAYS_SECONDS = (2, 5, 15, 30, 60)  # then keep retrying every 60s


def _normalise(raw: dict) -> dict:
    return {
        "index": raw["index"],
        "name": raw["name"],
        "image": raw.get("image"),
        "hp": raw.get("hit_points"),
        "type": raw.get("type"),
        "cr": raw.get("challenge_rating"),
    }


class MonsterCatalog:
    def __init__(self, redis=None, http_client_factory=httpx.AsyncClient):
        self._redis = redis
        self._client_factory = http_client_factory
        self._monsters: list[dict] | None = None
        self._by_index: dict[str, dict] = {}

    @property
    def ready(self) -> bool:
        return self._monsters is not None

    @property
    def monsters(self) -> list[dict] | None:
        return self._monsters

    def get(self, index: str) -> dict | None:
        return self._by_index.get(index)

    async def load(self) -> bool:
        """Load from the Redis cache, or fetch from the API and cache it. Returns True on success."""
        monsters = await self._read_cache()
        if monsters is None:
            try:
                monsters = sorted(await self._fetch(), key=lambda m: m["name"])
            except (httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
                logger.warning("Could not fetch monster catalog: %s", exc)
                return False
            await self._write_cache(monsters)
        self._monsters = monsters
        self._by_index = {m["index"]: m for m in monsters}
        return True

    async def load_until_ready(self) -> None:
        """Keep trying to load the catalog, backing off between attempts."""
        attempt = 0
        while not await self.load():
            await asyncio.sleep(RETRY_DELAYS_SECONDS[min(attempt, len(RETRY_DELAYS_SECONDS) - 1)])
            attempt += 1
        logger.info("Monster catalog ready: %d monsters", len(self._monsters))

    async def _fetch(self) -> list[dict]:
        async with self._client_factory(timeout=FETCH_TIMEOUT_SECONDS) as client:
            response = await client.post(GRAPHQL_URL, json={"query": QUERY})
            response.raise_for_status()
            payload = response.json()
        if payload.get("errors"):
            raise ValueError(f"GraphQL errors: {payload['errors']}")
        raw = payload["data"]["monsters"]
        if not raw:
            raise ValueError("API returned no monsters")
        return [_normalise(m) for m in raw]

    # The cache is best-effort: if Redis is unavailable we still serve from memory.
    async def _read_cache(self) -> list[dict] | None:
        if self._redis is None:
            return None
        try:
            cached = await self._redis.get(CACHE_KEY)
            return json.loads(cached) if cached else None
        except (RedisError, ValueError) as exc:
            logger.warning("Monster cache read failed: %s", exc)
            return None

    async def _write_cache(self, monsters: list[dict]) -> None:
        if self._redis is None:
            return
        try:
            await self._redis.set(CACHE_KEY, json.dumps(monsters), ex=CACHE_TTL_SECONDS)
        except RedisError as exc:
            logger.warning("Monster cache write failed: %s", exc)
