BEGIN;

-- Casamentos das brincadeiras (/casar, /aceito, /divorciar, /casais).
-- Uma linha por casal, por bot (user_id) + grupo, com os participantes em
-- ordem canônica (a < b). O bot também cria a tabela de forma idempotente
-- na primeira consulta (src/database/marriages.ts); esta migration existe
-- para auditoria e instalações novas.
CREATE TABLE IF NOT EXISTS group_marriages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
    group_jid TEXT NOT NULL,
    participant_a_jid TEXT NOT NULL,
    participant_b_jid TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT group_marriages_pair_unique
        UNIQUE (user_id, group_jid, participant_a_jid, participant_b_jid),
    CONSTRAINT group_marriages_different_participants
        CHECK (participant_a_jid <> participant_b_jid)
);

COMMIT;
