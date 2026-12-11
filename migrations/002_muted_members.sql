BEGIN;

-- Membros silenciados pelos comandos /mute e /desmute: o bot apaga tudo que
-- eles enviam no grupo. Uma linha por bot (user_id) + grupo + participante.
CREATE TABLE IF NOT EXISTS muted_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    group_jid TEXT NOT NULL,
    participant_jid TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT muted_members_unique UNIQUE (user_id, group_jid, participant_jid)
);

COMMIT;
