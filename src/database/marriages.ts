import { pool } from "./index.js";

/**
 * Casamentos das brincadeiras (/casar, /aceito, /divorciar, /casais).
 *
 * Uma linha por casal, por bot (user_id) + grupo. Os dois participantes
 * são guardados em ordem canônica (a < b) para o mesmo casal não entrar
 * duas vezes com os lados trocados.
 *
 * A tabela também está em migrations/003_group_marriages.sql para
 * auditoria; aqui ela é criada de forma idempotente na primeira consulta,
 * para o comando funcionar sem depender de migration manual em produção.
 */

export interface Marriage {
    participantAJid: string;
    participantBJid: string;
}

let tableReady: Promise<void> | null = null;

function assertUser(userId: string) {
    if (!userId?.trim()) {
        throw new Error("[MARRIAGES] userId inválido.");
    }
}

async function ensureMarriagesTable(): Promise<void> {
    if (!tableReady) {
        tableReady = pool
            .query(
                `CREATE TABLE IF NOT EXISTS group_marriages (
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
                )`,
            )
            .then(() => undefined)
            .catch((error) => {
                // Permite tentar de novo na próxima chamada.
                tableReady = null;
                throw error;
            });
    }

    await tableReady;
}

function canonicalPair(
    firstJid: string,
    secondJid: string,
): [string, string] {
    return firstJid < secondJid
        ? [firstJid, secondJid]
        : [secondJid, firstJid];
}

/** Casamento de um participante neste grupo, ou null se não estiver casado. */
export async function getMarriageFor(
    userId: string,
    groupJid: string,
    participantJid: string,
): Promise<Marriage | null> {
    assertUser(userId);
    await ensureMarriagesTable();

    const result = await pool.query<{
        participant_a_jid: string;
        participant_b_jid: string;
    }>(
        `SELECT participant_a_jid, participant_b_jid
         FROM group_marriages
         WHERE user_id = $1
           AND group_jid = $2
           AND (participant_a_jid = $3 OR participant_b_jid = $3)
         LIMIT 1`,
        [userId, groupJid, participantJid],
    );

    const row = result.rows[0];
    if (!row) return null;

    return {
        participantAJid: row.participant_a_jid,
        participantBJid: row.participant_b_jid,
    };
}

/** Todos os casais casados do grupo, do mais antigo para o mais novo. */
export async function listMarriages(
    userId: string,
    groupJid: string,
): Promise<Marriage[]> {
    assertUser(userId);
    await ensureMarriagesTable();

    const result = await pool.query<{
        participant_a_jid: string;
        participant_b_jid: string;
    }>(
        `SELECT participant_a_jid, participant_b_jid
         FROM group_marriages
         WHERE user_id = $1 AND group_jid = $2
         ORDER BY created_at ASC`,
        [userId, groupJid],
    );

    return result.rows.map((row) => ({
        participantAJid: row.participant_a_jid,
        participantBJid: row.participant_b_jid,
    }));
}

/**
 * Cria o casamento. Retorna false se algum dos dois já estiver casado
 * neste grupo (conferido de novo aqui, além da checagem do comando).
 */
export async function createMarriage(
    userId: string,
    groupJid: string,
    firstJid: string,
    secondJid: string,
): Promise<boolean> {
    assertUser(userId);
    await ensureMarriagesTable();

    const [participantAJid, participantBJid] = canonicalPair(
        firstJid,
        secondJid,
    );

    const result = await pool.query(
        `INSERT INTO group_marriages (
            user_id, group_jid, participant_a_jid, participant_b_jid
        )
        SELECT $1, $2, $3, $4
        WHERE NOT EXISTS (
            SELECT 1 FROM group_marriages
            WHERE user_id = $1 AND group_jid = $2
              AND (
                  participant_a_jid IN ($3, $4)
                  OR participant_b_jid IN ($3, $4)
              )
        )
        ON CONFLICT (user_id, group_jid, participant_a_jid, participant_b_jid)
        DO NOTHING`,
        [userId, groupJid, participantAJid, participantBJid],
    );

    return (result.rowCount ?? 0) > 0;
}

/**
 * Encerra o casamento do participante neste grupo.
 * Retorna o JID do ex-cônjuge, ou null se não estava casado.
 */
export async function deleteMarriageFor(
    userId: string,
    groupJid: string,
    participantJid: string,
): Promise<string | null> {
    assertUser(userId);
    await ensureMarriagesTable();

    const result = await pool.query<{
        participant_a_jid: string;
        participant_b_jid: string;
    }>(
        `DELETE FROM group_marriages
         WHERE user_id = $1
           AND group_jid = $2
           AND (participant_a_jid = $3 OR participant_b_jid = $3)
         RETURNING participant_a_jid, participant_b_jid`,
        [userId, groupJid, participantJid],
    );

    const row = result.rows[0];
    if (!row) return null;

    return row.participant_a_jid === participantJid
        ? row.participant_b_jid
        : row.participant_a_jid;
}
