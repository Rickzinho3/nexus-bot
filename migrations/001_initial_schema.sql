BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- The authenticated user table is owned by nexus-bot-central.
CREATE TABLE IF NOT EXISTS global_settings (
    user_id TEXT PRIMARY KEY REFERENCES public."user" (id) ON DELETE CASCADE,
    bot_name TEXT NOT NULL DEFAULT 'Nexus Bot',
    bot_personality TEXT NOT NULL DEFAULT 'Sem preferências adicionais.',
    command_prefix TEXT NOT NULL DEFAULT '.',
    timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    notify_events BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    group_jid TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT 'Grupo sem nome',
    member_count INTEGER,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT groups_user_group_unique UNIQUE (user_id, group_jid)
);

CREATE TABLE IF NOT EXISTS group_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    group_id UUID NOT NULL UNIQUE REFERENCES groups (id) ON DELETE CASCADE,
    managed BOOLEAN NOT NULL DEFAULT TRUE,
    enabled_features JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS moderation_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    group_id UUID NOT NULL UNIQUE REFERENCES groups (id) ON DELETE CASCADE,
    anti_link_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    allow_all_links BOOLEAN NOT NULL DEFAULT FALSE,
    allowed_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
    link_message TEXT NOT NULL DEFAULT 'Links não são permitidos neste grupo.',
    link_action TEXT NOT NULL DEFAULT 'delete',
    anti_spam_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    max_messages INTEGER NOT NULL DEFAULT 6,
    interval_seconds INTEGER NOT NULL DEFAULT 5,
    repeated_messages INTEGER NOT NULL DEFAULT 3,
    restriction_seconds INTEGER NOT NULL DEFAULT 60,
    spam_action TEXT NOT NULL DEFAULT 'warn',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS welcome_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    group_id UUID NOT NULL UNIQUE REFERENCES groups (id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    message TEXT NOT NULL DEFAULT 'Olá, {nome}! Seja bem-vindo ao grupo {grupo}.',
    image_url TEXT,
    delivery TEXT NOT NULL DEFAULT 'group',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS goodbye_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    group_id UUID NOT NULL UNIQUE REFERENCES groups (id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    message TEXT NOT NULL DEFAULT 'Até mais, {nome}! Você fará falta no grupo {grupo}.',
    image_url TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS warning_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    group_id UUID NOT NULL UNIQUE REFERENCES groups (id) ON DELETE CASCADE,
    max_warnings INTEGER NOT NULL DEFAULT 3,
    action_on_limit TEXT NOT NULL DEFAULT 'remove',
    expire_days INTEGER NOT NULL DEFAULT 30,
    message TEXT NOT NULL DEFAULT 'Você recebeu uma advertência neste grupo.',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS warning_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    group_id UUID NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
    participant_jid TEXT NOT NULL,
    participant_name TEXT NOT NULL DEFAULT 'Participante',
    reason TEXT NOT NULL DEFAULT '',
    applied_by TEXT NOT NULL DEFAULT 'Administrador',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS activity_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    group_id UUID REFERENCES groups (id) ON DELETE SET NULL,
    event_type TEXT NOT NULL,
    participant_name TEXT,
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS group_message_stats (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    group_jid TEXT NOT NULL,
    participant_jid TEXT NOT NULL,
    participant_name TEXT,
    message_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT group_message_stats_unique UNIQUE (user_id, group_jid, participant_jid)
);

CREATE TABLE IF NOT EXISTS bot_status (
    user_id TEXT PRIMARY KEY REFERENCES public."user" (id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'offline',
    last_seen TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS whatsapp_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL UNIQUE REFERENCES public."user" (id) ON DELETE CASCADE,
    phone_number TEXT,
    status TEXT NOT NULL DEFAULT 'disconnected',
    last_connected_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS whatsapp_auth_state (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL UNIQUE REFERENCES whatsapp_sessions (id) ON DELETE CASCADE,
    encrypted_data TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS activity_logs_user_created_idx
    ON activity_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS activity_logs_user_event_idx
    ON activity_logs (user_id, event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS warning_records_lookup_idx
    ON warning_records (user_id, group_id, participant_jid, created_at DESC);
CREATE INDEX IF NOT EXISTS groups_user_active_idx
    ON groups (user_id, is_active);

COMMIT;

