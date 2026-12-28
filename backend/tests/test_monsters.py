import httpx
import pytest

from monsters import CACHE_KEY, CACHE_TTL_SECONDS, MonsterCatalog
from tests.helpers import GOBLIN, RAW_MONSTERS, client_factory


class MemoryCache:
    """Stands in for the database cache (store.CatalogCache, tested in test_database.py)."""

    def __init__(self):
        self.data = {}
        self.asked_max_age = None

    async def get(self, key, max_age_seconds):
        self.asked_max_age = max_age_seconds
        return self.data.get(key)

    async def set(self, key, value):
        self.data[key] = value


def api_ok(calls):
    def handler(request):
        calls.append(request)
        return httpx.Response(200, json={"data": {"monsters": RAW_MONSTERS}})
    return handler


async def test_fetches_normalises_sorts_and_caches():
    cache = MemoryCache()
    calls = []
    catalog = MonsterCatalog(cache, client_factory(api_ok(calls)))
    assert not catalog.ready

    assert await catalog.load()

    assert len(calls) == 1
    assert [m.name for m in catalog.monsters] == ["Aboleth", "Goblin"]
    assert catalog.get("goblin").model_dump() == GOBLIN
    assert catalog.get("aboleth").size == "large"
    assert cache.data[CACHE_KEY] == [m.model_dump(mode="json") for m in catalog.monsters]
    assert cache.asked_max_age == CACHE_TTL_SECONDS  # a week-old catalog is refetched


async def test_cached_catalog_skips_the_api():
    cache = MemoryCache()
    await MonsterCatalog(cache, client_factory(api_ok([]))).load()

    calls = []
    catalog = MonsterCatalog(cache, client_factory(api_ok(calls)))
    assert await catalog.load()
    assert calls == []
    assert catalog.get("aboleth").hp == 135


@pytest.mark.parametrize("raw_size", [None, "", "Colossal", 3], ids=["missing", "empty", "unknown", "not-text"])
async def test_missing_or_unknown_size_counts_as_medium(raw_size):
    raw = {**RAW_MONSTERS[0], "size": raw_size}
    catalog = MonsterCatalog(None, client_factory(
        lambda request: httpx.Response(200, json={"data": {"monsters": [raw]}})))
    assert await catalog.load()
    assert catalog.get("goblin").size == "medium"


def _raise_connect_error(request):
    raise httpx.ConnectError("network down", request=request)


@pytest.mark.parametrize("handler", [
    lambda request: httpx.Response(500),
    lambda request: httpx.Response(200, json={"errors": [{"message": "boom"}]}),
    lambda request: httpx.Response(200, json={"data": {"monsters": []}}),
    _raise_connect_error,
], ids=["http-500", "graphql-error", "empty-list", "network-error"])
async def test_api_failure_leaves_catalog_not_ready(handler):
    catalog = MonsterCatalog(None, client_factory(handler))
    assert not await catalog.load()
    assert not catalog.ready
    assert catalog.monsters is None


class UnavailableCache:
    async def get(self, *args, **kwargs):
        raise OSError("database down")

    async def set(self, *args, **kwargs):
        raise OSError("database down")


async def test_a_cached_catalog_in_an_old_shape_is_fetched_again():
    cache = MemoryCache()
    cache.data[CACHE_KEY] = [{"name": "Goblin"}]  # no index: not a catalog entry any more
    calls = []
    catalog = MonsterCatalog(cache, client_factory(api_ok(calls)))
    assert await catalog.load()
    assert len(calls) == 1 and catalog.get("goblin").name == "Goblin"


async def test_still_loads_when_the_cache_is_down():
    catalog = MonsterCatalog(UnavailableCache(), client_factory(api_ok([])))
    assert await catalog.load()
    assert catalog.get("goblin").name == "Goblin"
