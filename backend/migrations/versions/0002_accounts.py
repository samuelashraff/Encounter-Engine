"""Accounts: users, logged-in browsers, session owners, and members' accounts.

Revision ID: 0002
Revises: 0001
Created: 2026-12-27
"""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("display_name", sa.String(50), nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_users"),
        sa.UniqueConstraint("email", name="uq_users_email"),
    )

    op.create_table(
        "auth_sessions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_auth_sessions"),
        sa.UniqueConstraint("token_hash", name="uq_auth_sessions_token_hash"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_auth_sessions_user_id_users",
                                ondelete="CASCADE"),
    )
    op.create_index("ix_auth_sessions_user_id", "auth_sessions", ["user_id"])
    op.create_index("ix_auth_sessions_expires_at", "auth_sessions", ["expires_at"])

    op.add_column("sessions", sa.Column("owner_user_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("fk_sessions_owner_user_id_users", "sessions", "users",
                          ["owner_user_id"], ["id"], ondelete="SET NULL")
    op.create_index("ix_sessions_owner_user_id", "sessions", ["owner_user_id"])

    op.add_column("members", sa.Column("user_id", sa.Uuid(), nullable=True))
    op.create_foreign_key("fk_members_user_id_users", "members", "users",
                          ["user_id"], ["id"], ondelete="SET NULL")


def downgrade() -> None:
    op.drop_constraint("fk_members_user_id_users", "members", type_="foreignkey")
    op.drop_column("members", "user_id")
    op.drop_index("ix_sessions_owner_user_id", table_name="sessions")
    op.drop_constraint("fk_sessions_owner_user_id_users", "sessions", type_="foreignkey")
    op.drop_column("sessions", "owner_user_id")
    op.drop_table("auth_sessions")
    op.drop_table("users")
