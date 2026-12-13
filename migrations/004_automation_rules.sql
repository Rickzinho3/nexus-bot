BEGIN;

-- Automações: respostas automáticas por palavra-chave, por dono (user_id).
-- Configuradas no painel/app; o bot lê as regras ativas com cache de 30s.
-- O bot e o painel também criam a tabela de forma idempotente na primeira
-- consulta; esta migration existe para auditoria e instalações novas.
CREATE TABLE IF NOT EXISTS automation_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    trigger TEXT NOT NULL,
    match_mode TEXT NOT NULL DEFAULT 'contains'
        CHECK (match_mode IN ('contains', 'starts_with', 'exact')),
    response TEXT NOT NULL,
    quote_reply BOOLEAN NOT NULL DEFAULT TRUE,
    scope TEXT NOT NULL DEFAULT 'all'
        CHECK (scope IN ('all', 'selected')),
    group_jids JSONB NOT NULL DEFAULT '[]'::jsonb,
    cooldown_seconds INTEGER NOT NULL DEFAULT 60
        CHECK (cooldown_seconds BETWEEN 0 AND 86400),
    ignore_admins BOOLEAN NOT NULL DEFAULT FALSE,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS automation_rules_user_enabled_idx
    ON automation_rules (user_id, enabled);

COMMIT;
