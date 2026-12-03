"""Table musical_analyses : résultats versionnés du moteur musical.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-03 18:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def upgrade() -> None:
    op.create_table(
        "musical_analyses",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("audio_asset_id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=True),
        sa.Column("engine_name", sa.String(length=64), nullable=False),
        sa.Column("engine_version", sa.String(length=32), nullable=False),
        sa.Column("schema_version", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("tempo", JSON, nullable=False),
        sa.Column("beats", JSON, nullable=False),
        sa.Column("key", JSON, nullable=False),
        sa.Column("extra", JSON, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('completed', 'partial', 'unavailable', 'failed')", name="ck_musical_analyses_status"
        ),
        sa.ForeignKeyConstraint(["audio_asset_id"], ["audio_assets.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["job_id"], ["processing_jobs.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_musical_analyses_audio_created", "musical_analyses", ["audio_asset_id", "created_at"], unique=False
    )
    op.create_index("ix_musical_analyses_job", "musical_analyses", ["job_id"], unique=False)
    op.create_index("ix_musical_analyses_project", "musical_analyses", ["project_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_musical_analyses_project", table_name="musical_analyses")
    op.drop_index("ix_musical_analyses_job", table_name="musical_analyses")
    op.drop_index("ix_musical_analyses_audio_created", table_name="musical_analyses")
    op.drop_table("musical_analyses")
