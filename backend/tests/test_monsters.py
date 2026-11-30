import json

import fakeredis
import httpx
import pytest
from redis.exceptions import ConnectionError as RedisConnectionError

from monsters import CACHE_KEY, CACHE_TTL_SECONDS, MonsterCatalog

RAW = [
    {"index": "goblin", "name": "Goblin", "image": "/api/images/monsters/goblin.png",
     "hit_points": 7, "type": "humanoid", "challenge_rating": 0.25},
    {"index": "aboleth", "name": "Aboleth", "image": None,
     "hit_points": 135, "type": "aberration", "challenge_rating": 10},
]


def client_factory(handler):
    """Make MonsterCatalog's HTTP client answer from `handler` instead of the network."""
    def factory(**kwargs):
        return httpx.AsyncClient(transport=httpx.MockTransport(handler), **kwargs)
    return factory


def api_ok(calls):
    def handler(request):
        calls.append(request)
        return httpx.Response(200, json={"data": {"monsters": RAW}})
    return handler


async def test_fetches_normalises_sorts_and_caches():
    redis = fakeredis.FakeAsyncRedis(decode_responses=True)
    calls = []
    catalog = MonsterCatalog(redis, client_factory(api_ok(calls)))
    assert not catalog.ready

    assert await catalog.load()

    assert len(calls) == 1
    assert [m["name"] for m in catalog.monsters] == ["Aboleth", "Goblin"]
    assert catalog.get("goblin") == {
        "index": "goblin", "name": "Goblin", "image": "/api/images/monsters/goblin.png",
        "hp": 7, "type": "humanoid", "cr": 0.25,
    }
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
