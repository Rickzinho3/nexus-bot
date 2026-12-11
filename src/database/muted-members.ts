import { pool } from "./index.js";

// Cache por (bot, grupo): o handler consulta a cada mensagem do grupo, então a
// lista fica em memória e só é recarregada depois de mute/desmute.
const cache = new Map<string, Set<string>>();

const cacheKey = (userId: string, groupJid: string) => `${userId}|${groupJid}`;

function assertUser(userId: string) {
    if (!userId?.trim()) {
        throw new Error("[MUTE] userId inválido.");
    }
}

export async function listMutedMembers(
    userId: string,
    groupJid: string,
): Promise<string[]> {
    assertUser(userId);

    const result = await pool.query<{ participant_jid: string }>(
        `SELECT participant_jid
         FROM muted_members
         WHERE user_id = $1 AND group_jid = $2
         ORDER BY created_at ASC`,
        [userId, groupJid],
    );

    const jids = result.rows.map((row) => row.participant_jid);
    cache.set(cacheKey(userId, groupJid), new Set(jids));
    return jids;
}

/** Retorna false se o membro já estava silenciado. */
export async function muteMember(
    userId: string,
    groupJid: string,
    participantJid: string,
): Promise<boolean> {
    assertUser(userId);

    const result = await pool.query(
        `INSERT INTO muted_members (user_id, group_jid, participant_jid)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, group_jid, participant_jid) DO NOTHING`,
        [userId, groupJid, participantJid],
    );

    cache.delete(cacheKey(userId, groupJid));
    return (result.rowCount ?? 0) > 0;
}

/** Retorna false se o membro não estava silenciado. */
export async function unmuteMember(
    userId: string,
    groupJid: string,
    participantJid: string,
): Promise<boolean> {
    assertUser(userId);

    const result = await pool.query(
        `DELETE FROM muted_members
         WHERE user_id = $1 AND group_jid = $2 AND participant_jid = $3`,
        [userId, groupJid, participantJid],
    );

    cache.delete(cacheKey(userId, groupJid));
    return (result.rowCount ?? 0) > 0;
}

/**
 * Diz se algum dos JIDs do remetente está silenciado. O WhatsApp pode mandar o
 * mesmo membro como número ou como LID, por isso recebe todos os candidatos.
 */
export async function isAnyMuted(
    userId: string,
    groupJid: string,
    senderJids: string[],
): Promise<boolean> {
    assertUser(userId);

    const key = cacheKey(userId, groupJid);
    let muted = cache.get(key);
    if (!muted) {
        await listMutedMembers(userId, groupJid);
        muted = cache.get(key);
    }
    return senderJids.some((jid) => muted?.has(jid));
}
