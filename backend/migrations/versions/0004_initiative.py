"""Initiative and turn order: combats, tokens' initiative, and numbered monsters.

Revision ID: 0004
Revises: 0003
Created: 2026-12-28
"""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tokens", sa.Column("number", sa.Integer(), nullable=True))
    op.add_column("tokens", sa.Column("initiative", sa.Integer(), nullable=True))
    op.add_column("tokens", sa.Column("initiative_tiebreak", sa.Integer(), server_default="0", nullable=False))
    # Number the monsters already on boards, per session and kind, in the order they were placed.
    op.execute("""
        UPDATE tokens SET number = numbered.n
        FROM (SELECT id, row_number() OVER (PARTITION BY session_id, monster->>'index' ORDER BY seq) AS n
              FROM tokens WHERE kind = 'monster') AS numbered
        WHERE tokens.id = numbered.id
    """)

    op.create_table(
        "combats",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("session_id", sa.Uuid(), nullable=False),
        sa.Column("phase", sa.String(10), nullable=False),
        sa.Column("round", sa.Integer(), server_default="0", nullable=False),
        sa.Column("turn_token_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_combats"),
        sa.ForeignKeyConstraint(["session_id"], ["sessions.id"], name="fk_combats_session_id_sessions",
                                ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["turn_token_id"], ["tokens.id"], name="fk_combats_turn_token_id_tokens",
                                ondelete="SET NULL"),
        sa.UniqueConstraint("session_id", name="uq_combats_session_id"),
        sa.CheckConstraint("phase IN ('rolling', 'running')", name="ck_combats_phase"),
        sa.CheckConstraint("round >= 0", name="ck_combats_round_not_negative"),
    )


def downgrade() -> None:
    op.drop_table("combats")
    op.drop_column("tokens", "initiative_tiebreak")
    op.drop_column("tokens", "initiative")
    op.drop_column("tokens", "number")
