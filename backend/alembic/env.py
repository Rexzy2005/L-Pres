from logging.config import fileConfig

from sqlalchemy import engine_from_config
from sqlalchemy import pool
import sqlalchemy as sa

from alembic import context

from app.core.config import settings
from app.database.base import Base
import app.models  # Register legacy tables on the shared metadata.
from app.ilms import gps_models, identity_models, records_models, trade_models
from app.ilms import hardware_models, hardware_registry_models
from app.ilms.health import models as health_models
from app.ilms.comms import messaging as message_models, notifications as notification_models, storage as file_models

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata

# ConfigParser treats percent signs in URL-encoded database credentials as
# interpolation markers. Doubling them here preserves the connection URI when
# Alembic reads the option back.
config.set_main_option(
    "sqlalchemy.url",
    settings.migration_connection_url().get_secret_value().replace("%", "%%"),
)


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        version_table_col_type=sa.String(128),
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    supplied_connection = config.attributes.get("connection")
    if supplied_connection is not None:
        context.configure(connection=supplied_connection, target_metadata=target_metadata, version_table_col_type=sa.String(128))
        with context.begin_transaction():
            context.run_migrations()
        return

    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            version_table_col_type=sa.String(128),
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
