"""The database itself: the migrations build exactly the schema in db.py, and the catalog cache
keeps values only as long as asked."""
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import text

from db import metadata
from store import CatalogCache


async def test_the_migrations_build_the_schema_in_db_py(engine):
    """If this fails, db.py and migrations/versions/ disagree: add (or fix) a migration."""
    async with engine.connect() as conn:
        differences = await conn.run_sync(
            lambda sync_conn: compare_metadata(MigrationContext.configure(sync_conn), metadata))
    assert differences == []


async def test_the_catalog_cache_keeps_values_while_they_are_fresh(engine):
    cache = CatalogCache(engine)
    assert await cache.get("catalog", max_age_seconds=60) is None

    await cache.set("catalog", [{"index": "goblin"}])
    assert await cache.get("catalog", max_age_seconds=60) == [{"index": "goblin"}]
    await cache.set("catalog", [{"index": "orc"}])  # replaced, not duplicated
    assert await cache.get("catalog", max_age_seconds=60) == [{"index": "orc"}]

    async with engine.begin() as conn:
        await conn.execute(text("UPDATE monster_catalog SET fetched_at = now() - interval '2 minutes'"))
    assert await cache.get("catalog", max_age_seconds=60) is None  # too old: refetch
