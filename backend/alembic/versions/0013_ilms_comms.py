"""Durable ILMS conversations, private attachment metadata and notifications."""

from alembic import op

revision = "0013_ilms_comms"
down_revision = "0012_ilms_gps"
branch_labels = None
depends_on = None

TABLES = (
    "ilms_conversations", "ilms_conversation_members", "ilms_messages",
    "ilms_private_files", "ilms_notifications", "ilms_notification_preferences",
    "ilms_delivery_outbox",
)


def upgrade():
    statements = (
        """CREATE TABLE ilms_conversations (
            id uuid PRIMARY KEY, context_type varchar(32) NOT NULL, context_id uuid NOT NULL,
            participant_key varchar(300) NOT NULL, title varchar(160) NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE(context_type, context_id, participant_key))""",
        """CREATE TABLE ilms_conversation_members (
            conversation_id uuid NOT NULL REFERENCES ilms_conversations(id) ON DELETE CASCADE,
            user_id uuid NOT NULL REFERENCES users(id), read_at timestamptz,
            PRIMARY KEY(conversation_id, user_id))""",
        "CREATE INDEX ilms_conversation_members_user_idx ON ilms_conversation_members(user_id, conversation_id)",
        """CREATE TABLE ilms_messages (
            id uuid PRIMARY KEY, conversation_id uuid NOT NULL REFERENCES ilms_conversations(id) ON DELETE CASCADE,
            sender_id uuid NOT NULL REFERENCES users(id), body varchar(4000) NOT NULL,
            created_at timestamptz NOT NULL DEFAULT clock_timestamp())""",
        "CREATE INDEX ilms_messages_history_idx ON ilms_messages(conversation_id, created_at DESC, id DESC)",
        """CREATE TABLE ilms_private_files (
            id uuid PRIMARY KEY, object_key varchar(180) NOT NULL UNIQUE, filename varchar(160) NOT NULL,
            content_type varchar(100) NOT NULL, size_bytes integer NOT NULL CHECK(size_bytes > 0),
            classification varchar(32) NOT NULL,
            owner_id uuid NOT NULL REFERENCES users(id), resource_type varchar(32) NOT NULL,
            resource_id uuid NOT NULL, message_id uuid REFERENCES ilms_messages(id),
            created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz)""",
        "CREATE INDEX ilms_private_files_resource_idx ON ilms_private_files(resource_type, resource_id)",
        """CREATE TABLE ilms_notifications (
            id uuid PRIMARY KEY, recipient_id uuid NOT NULL REFERENCES users(id), kind varchar(48) NOT NULL,
            title varchar(160) NOT NULL, body varchar(1000) NOT NULL, resource_type varchar(32),
            resource_id uuid, event_key varchar(200), available_at timestamptz NOT NULL DEFAULT now(),
            created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
            UNIQUE(recipient_id, event_key))""",
        "CREATE INDEX ilms_notification_recipient_idx ON ilms_notifications(recipient_id, available_at DESC, id DESC)",
        """CREATE TABLE ilms_notification_preferences (
            user_id uuid NOT NULL REFERENCES users(id), kind varchar(48) NOT NULL,
            channel varchar(12) NOT NULL CHECK(channel IN ('in_app','sms','email','push')),
            enabled boolean NOT NULL, PRIMARY KEY(user_id, kind, channel))""",
        """CREATE TABLE ilms_delivery_outbox (
            id uuid PRIMARY KEY, notification_id uuid NOT NULL REFERENCES ilms_notifications(id) ON DELETE CASCADE,
            channel varchar(12) NOT NULL CHECK(channel IN ('sms','email','push')),
            status varchar(12) NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued','processing','retry','accepted','delivered','failed','suppressed')),
            attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL,
            lease_until timestamptz, claim_token uuid, provider_reference varchar(255), last_error varchar(120),
            updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(notification_id, channel))""",
        "CREATE UNIQUE INDEX ilms_delivery_outbox_reference_idx ON ilms_delivery_outbox(channel,provider_reference) WHERE provider_reference IS NOT NULL",
        "CREATE INDEX ilms_delivery_outbox_due_idx ON ilms_delivery_outbox(status, next_attempt_at)",
    )
    for sql in statements:
        op.execute(sql)
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade():
    for table in reversed(TABLES):
        op.drop_table(table)
