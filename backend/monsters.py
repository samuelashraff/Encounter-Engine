"""Monster catalog: fetched once from the D&D 5e API, cached in the database, served from memory."""
import asyncio
import logging
from typing import Protocol

import httpx
from pydantic import ValidationError

from models.monsters import Monster, MonsterInfo

# Reuse uvicorn's logger so messages show up in the server output.
logger = logging.getLogger("uvicorn.error")

GRAPHQL_URL = "https://www.dnd5eapi.co/graphql/2014"
# One request returns every monster (334 in the 2014 SRD) with the fields we need.
QUERY = "{ monsters(limit: 1000) { index name image hit_points type challenge_rating size } }"
# Bump the version whenever the stored fields change, so an old cached catalog isn't served.
CACHE_KEY = "catalog:monsters:v2"
CACHE_TTL_SECONDS = 7 * 24 * 60 * 60
FETCH_TIMEOUT_SECONDS = 15
RETRY_DELAYS_SECONDS = (2, 5, 15, 30, 60)  # then keep retrying every 60s

# D&D creature sizes. The API spells them "Large" etc.; we store them lowercase.
SIZES = ("tiny", "small", "medium", "large", "huge", "gargantuan")


# How many squares wide (and tall) each size covers on the grid. Tiny creatures can share a
# square by the rules, but on our board they take one like Small and Medium ones.
SQUARES_BY_SIZE = {"tiny": 1, "small": 1, "medium": 1, "large": 2, "huge": 3, "gargantuan": 4}


def footprint_squares(monster: MonsterInfo) -> int:
    """The width (and height) of a monster's token, in squares. (Tokens placed before sizes
    existed count as medium: one square.)"""
    return SQUARES_BY_SIZE.get(monster.size, 1)


def _size(raw_size) -> str:
    size = raw_size.lower() if isinstance(raw_size, str) else None
    return size if size in SIZES else "medium"


def _normalise(raw: dict) -> Monster:
    """A monster from the API's JSON."""
    return Monster(index=raw["index"], name=raw["name"], image=raw.get("image"), hp=raw.get("hit_points"),
                   type=raw.get("type"), cr=raw.get("challenge_rating"), size=_size(raw.get("size")))


class Cache(Protocol):
    """Where the catalog is cached between restarts (store.CatalogCache in the app): a key ->
    JSON store."""

    async def get(self, key: str, max_age_seconds: int): ...

    async def set(self, key: str, value) -> None: ...


class MonsterCatalog:
    def __init__(self, cache: Cache | None = None, http_client_factory=httpx.AsyncClient):
        self._cache = cache
        self._client_factory = http_client_factory
        self._monsters: list[Monster] | None = None
        self._by_index: dict[str, Monster] = {}

    @property
    def ready(self) -> bool:
        return self._monsters is not None

    @property
    def monsters(self) -> list[Monster] | None:
        return self._monsters

    def get(self, index: str) -> Monster | None:
        return self._by_index.get(index)

    async def load(self) -> bool:
        """Load from the cache, or fetch from the API and cache it. Returns True on success."""
        monsters = await self._read_cache()
        if monsters is None:
            try:
                monsters = sorted(await self._fetch(), key=lambda m: m.name)
            except (httpx.HTTPError, KeyError, TypeError, ValueError) as exc:  # incl. ValidationError
                logger.warning("Could not fetch monster catalog: %s", exc)
                return False
            await self._write_cache(monsters)
        self._monsters = monsters
        self._by_index = {m.index: m for m in monsters}
        return True

    async def load_until_ready(self) -> None:
        """Keep trying to load the catalog, backing off between attempts."""
        attempt = 0
        while not await self.load():
            await asyncio.sleep(RETRY_DELAYS_SECONDS[min(attempt, len(RETRY_DELAYS_SECONDS) - 1)])
            attempt += 1
        logger.info("Monster catalog ready: %d monsters", len(self._monsters))

    async def _fetch(self) -> list[Monster]:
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

    # The cache is best-effort: if it fails (say the database is down), the catalog comes from
    # the API and is served from memory, so nothing here may stop the catalog from loading.
    async def _read_cache(self) -> list[Monster] | None:
        if self._cache is None:
            return None
        try:
            cached = await self._cache.get(CACHE_KEY, CACHE_TTL_SECONDS)
        except Exception as exc:  # noqa: BLE001 - deliberately broad, see above
            logger.warning("Monster cache read failed: %s", exc)
            return None
        if cached is None:
            return None
        try:
            return [Monster.model_validate(m) for m in cached]
        except ValidationError as exc:  # stale or damaged: fetch it again
            logger.warning("Ignoring the cached monster catalog: %s", exc)
            return None

    async def _write_cache(self, monsters: list[Monster]) -> None:
        if self._cache is None:
            return
        try:
            await self._cache.set(CACHE_KEY, [m.model_dump(mode="json") for m in monsters])
        except Exception as exc:  # noqa: BLE001 - deliberately broad, see above
            logger.warning("Monster cache write failed: %s", exc)
