"""Initial schema: sessions, members, tokens and the monster catalog cache (moved from Redis).

Revision ID: 0001
Revises:
Created: 2026-12-26
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "sessions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(8), nullable=False),
        sa.Column("title", sa.String(60), nullable=False),
        sa.Column("cols", sa.Integer(), nullable=False),
        sa.Column("rows", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_sessions"),
        sa.UniqueConstraint("code", name="uq_sessions_code"),
    )
    op.create_index("ix_sessions_updated_at", "sessions", ["updated_at"])

    op.create_table(
        "members",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("session_id", sa.Uuid(), nullable=False),
        sa.Column("player_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.String(10), nullable=False),
        sa.Column("name", sa.String(30), nullable=True),
        sa.Column("start_hp_current", sa.Integer(), nullable=True),
        sa.Column("start_hp_max", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_members"),
        sa.ForeignKeyConstraint(["session_id"], ["sessions.id"], name="fk_members_session_id_sessions",
                                ondelete="CASCADE"),
        sa.UniqueConstraint("session_id", "player_id", name="uq_members_session_player"),
        sa.CheckConstraint("role IN ('dm', 'player')", name="ck_members_role"),
    )
    op.create_index("uq_members_one_dm_per_session", "members", ["session_id"], unique=True,
                    postgresql_where=sa.text("role = 'dm'"))

    op.create_table(
        "tokens",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("seq", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("session_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("monster", postgresql.JSONB(), nullable=True),
        sa.Column("owner", sa.Uuid(), nullable=True),
        sa.Column("name", sa.String(30), nullable=True),
        sa.Column("x", sa.Float(), nullable=False),
        sa.Column("y", sa.Float(), nullable=False),
        sa.Column("zone", sa.String(5), server_default="board", nullable=False),
        sa.Column("hp_current", sa.Integer(), nullable=True),
        sa.Column("hp_max", sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_tokens"),
        sa.ForeignKeyConstraint(["session_id"], ["sessions.id"], name="fk_tokens_session_id_sessions",
                                ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner"], ["members.id"], name="fk_tokens_owner_members", ondelete="CASCADE"),
        sa.CheckConstraint("kind IN ('monster', 'player')", name="ck_tokens_kind"),
        sa.CheckConstraint("zone IN ('board', 'bench')", name="ck_tokens_zone"),
        sa.CheckConstraint("(hp_current IS NULL) = (hp_max IS NULL)", name="ck_tokens_hp_both_or_neither"),
        sa.CheckConstraint("hp_current BETWEEN 0 AND hp_max", name="ck_tokens_hp_in_range"),
    )
    op.create_index("ix_tokens_session_id", "tokens", ["session_id"])

    op.create_table(
        "monster_catalog",
        sa.Column("key", sa.String(50), nullable=False),
        sa.Column("data", postgresql.JSONB(), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("key", name="pk_monster_catalog"),
    )


def downgrade() -> None:
    op.drop_table("monster_catalog")
    op.drop_table("tokens")
    op.drop_table("members")
    op.drop_table("sessions")
