"""The PostgreSQL schema, as SQLAlchemy Core tables.

Every change to it goes through an Alembic migration (migrations/versions/): edit the tables
here, then add a migration that makes the same change (`alembic revision -m "..."`, or
`--autogenerate` against a database at the previous version). The tests run every migration
against an empty database, so a migration that doesn't match these tables fails them.
"""
from sqlalchemy import (BigInteger, CheckConstraint, Column, DateTime, Float, ForeignKey, Identity,
                        Index, Integer, MetaData, String, Table, UniqueConstraint, func)
from sqlalchemy.dialects.postgresql import JSONB

# Predictable constraint names, so migrations can refer to them.
metadata = MetaData(naming_convention={
    "ix": "ix_%(table_name)s_%(column_0_name)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
})


def _timestamp(name: str) -> Column:
    return Column(name, DateTime(timezone=True), nullable=False, server_default=func.now())


sessions = Table(
    "sessions", metadata,
    Column("id", String(8), primary_key=True),
    Column("title", String(60), nullable=False),
    Column("cols", Integer, nullable=False),  # board size, in grid squares
    Column("rows", Integer, nullable=False),
    _timestamp("created_at"),
    # Every change bumps this; sessions expire after SESSION_TTL_SECONDS without any.
    _timestamp("updated_at"),
)
Index("ix_sessions_updated_at", sessions.c.updated_at)

members = Table(
    "members", metadata,
    # Public id, for the players list and token owners. player_id is private: it's the id the
    # player's browser keeps, and knowing it lets you act as that player.
    Column("id", String(8), primary_key=True),
    Column("session_id", String(8), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False),
    Column("player_id", String(36), nullable=False),
    Column("role", String(10), nullable=False),
    Column("name", String(30)),  # the character's (players only)
    # The HP a player joined with, for (re)creating their token.
    Column("start_hp_current", Integer),
    Column("start_hp_max", Integer),
    _timestamp("created_at"),
    UniqueConstraint("session_id", "player_id", name="uq_members_session_player"),
    CheckConstraint("role IN ('dm', 'player')", name="role"),
)
# At most one DM per session: two people choosing DM at once can't both get it.
Index("uq_members_one_dm_per_session", members.c.session_id, unique=True,
      postgresql_where=members.c.role == "dm")

tokens = Table(
    "tokens", metadata,
    Column("id", String(12), primary_key=True),
    Column("seq", BigInteger, Identity(), nullable=False),  # placement order
    Column("session_id", String(8), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False),
    Column("kind", String(10), nullable=False),
    Column("monster", JSONB),  # monster tokens: the catalog entry when it was placed
    # Player tokens: the member's public id, and the character's name.
    Column("owner", String(8), ForeignKey("members.id", ondelete="CASCADE")),
    Column("name", String(30)),
    # The token's centre, in grid squares within its zone (see board.py).
    Column("x", Float, nullable=False),
    Column("y", Float, nullable=False),
    Column("zone", String(5), nullable=False, server_default="board"),
    Column("hp_current", Integer),
    Column("hp_max", Integer),
    CheckConstraint("kind IN ('monster', 'player')", name="kind"),
    CheckConstraint("zone IN ('board', 'bench')", name="zone"),
    CheckConstraint("(hp_current IS NULL) = (hp_max IS NULL)", name="hp_both_or_neither"),
    CheckConstraint("hp_current BETWEEN 0 AND hp_max", name="hp_in_range"),
)
Index("ix_tokens_session_id", tokens.c.session_id)

# The monster catalog fetched from the D&D 5e API, cached so restarts don't refetch it.
monster_catalog = Table(
    "monster_catalog", metadata,
    Column("key", String(50), primary_key=True),
    Column("data", JSONB, nullable=False),
    _timestamp("fetched_at"),
)
