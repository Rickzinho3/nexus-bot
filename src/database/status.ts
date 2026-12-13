import { pool } from "./index.js";

export async function updateBotStatus(
    userId: string,
    status: "online" | "offline",
): Promise<void> {
    if (!userId?.trim()) {
        throw new Error("[DATABASE] userId não foi definido.");
    }

    await pool.query(
        `INSERT INTO bot_status (
            user_id,
            status,
            last_seen,
            updated_at
        )
        VALUES ($1, $2, NOW(), NOW())
        ON CONFLICT (user_id)
        DO UPDATE SET
            status = EXCLUDED.status,
            last_seen = NOW(),
            updated_at = NOW()`,
        [userId, status],
    );

    console.log(`[DATABASE] Status do bot (${userId}): ${status}`);
}

export async function getBotStatus(userId: string): Promise<string | null> {
    if (!userId?.trim()) {
        throw new Error("[DATABASE] userId não foi definido.");
    }

    const result = await pool.query(
        `SELECT status FROM bot_status
        WHERE user_id = $1`,
        [userId],
    );

    if (result.rows.length === 0) {
        return null;
    }

    return result.rows[0].status;
}

/**
 * Status do bot com o instante da última atualização (last_seen).
 * Usado pelos comandos de ping e de informações para calcular há
 * quanto tempo o bot está off-line.
 */
export async function getBotStatusDetails(userId: string): Promise<{
    status: string;
    last_seen: string | null;
} | null> {
    if (!userId?.trim()) {
        throw new Error("[DATABASE] userId não foi definido.");
    }

    const result = await pool.query<{
        status: string;
        last_seen: string | null;
    }>(
        `SELECT status, last_seen FROM bot_status
        WHERE user_id = $1`,
        [userId],
    );

    if (result.rows.length === 0) {
        return null;
    }

    return result.rows[0];
}

/**
 * Heartbeat: renova last_seen de quem está online, sem mudar o status.
 * O painel usa last_seen velho (>3 min) com status online para detectar
 * que o processo morreu/pausou (ele não consegue avisar a própria morte)
 * e disparar o push "Bot offline".
 */
export async function touchBotHeartbeat(userId: string): Promise<void> {
    if (!userId?.trim()) return;
    await pool.query(
        `UPDATE bot_status SET last_seen = NOW()
        WHERE user_id = $1 AND status = 'online'`,
        [userId],
    );
}
