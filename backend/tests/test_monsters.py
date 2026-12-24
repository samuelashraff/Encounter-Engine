import json

import fakeredis
import httpx
import pytest
from redis.exceptions import ConnectionError as RedisConnectionError

from monsters import CACHE_KEY, CACHE_TTL_SECONDS, MonsterCatalog
from tests.helpers import GOBLIN, RAW_MONSTERS, client_factory


def api_ok(calls):
    def handler(request):
        calls.append(request)
        return httpx.Response(200, json={"data": {"monsters": RAW_MONSTERS}})
    return handler


async def test_fetches_normalises_sorts_and_caches():
    redis = fakeredis.FakeAsyncRedis(decode_responses=True)
    calls = []
    catalog = MonsterCatalog(redis, client_factory(api_ok(calls)))
    assert not catalog.ready

    assert await catalog.load()

    assert len(calls) == 1
    assert [m["name"] for m in catalog.monsters] == ["Aboleth", "Goblin"]
    assert catalog.get("goblin") == GOBLIN
    assert catalog.get("aboleth")["size"] == "large"
    assert json.loads(await redis.get(CACHE_KEY)) == catalog.monsters
    assert 0 < await redis.ttl(CACHE_KEY) <= CACHE_TTL_SECONDS


async def test_cached_catalog_skips_the_api():
    redis = fakeredis.FakeAsyncRedis(decode_responses=True)
    await MonsterCatalog(redis, client_factory(api_ok([]))).load()

    calls = []
    catalog = MonsterCatalog(redis, client_factory(api_ok(calls)))
    assert await catalog.load()
    assert calls == []
    assert catalog.get("aboleth")["hp"] == 135


@pytest.mark.parametrize("raw_size", [None, "", "Colossal", 3], ids=["missing", "empty", "unknown", "not-text"])
async def test_missing_or_unknown_size_counts_as_medium(raw_size):
    raw = {**RAW_MONSTERS[0], "size": raw_size}
    catalog = MonsterCatalog(None, client_factory(
        lambda request: httpx.Response(200, json={"data": {"monsters": [raw]}})))
    assert await catalog.load()
    assert catalog.get("goblin")["size"] == "medium"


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


class UnavailableRedis:
    async def get(self, *args, **kwargs):
        raise RedisConnectionError("redis down")

    async def set(self, *args, **kwargs):
        raise RedisConnectionError("redis down")


async def test_still_loads_when_redis_is_down():
    catalog = MonsterCatalog(UnavailableRedis(), client_factory(api_ok([])))
    assert await catalog.load()
    assert catalog.get("goblin")["name"] == "Goblin"
