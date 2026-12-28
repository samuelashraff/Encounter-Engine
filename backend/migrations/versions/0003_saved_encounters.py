"""Saved encounters: the monsters on a board, kept in the DM's account.

Revision ID: 0003
Revises: 0002
Created: 2026-12-27
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "encounters",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("monsters", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_encounters"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_encounters_user_id_users",
                                ondelete="CASCADE"),
        sa.UniqueConstraint("user_id", "name", name="uq_encounters_user_id_name"),
    )


def downgrade() -> None:
    op.drop_table("encounters")
