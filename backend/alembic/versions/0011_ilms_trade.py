"""Add ILMS exchange and institutional market records.

Revision ID: 0011_ilms_trade
Revises: 0010_ilms_health
"""
from alembic import op
from app.models.user import User  # noqa: F401
from app.ilms.records_models import IlmsAnimal  # noqa: F401
from app.ilms.trade_models import TABLES

revision = "0011_ilms_trade"
down_revision = "0010_ilms_health"
branch_labels = None
depends_on = None

def upgrade():
    for table in TABLES:
        table.create(op.get_bind())
        op.execute(f'ALTER TABLE public."{table.name}" ENABLE ROW LEVEL SECURITY')

def downgrade():
    for table in reversed(TABLES):
        table.drop(op.get_bind())
