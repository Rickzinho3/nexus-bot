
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

export async function getBotStatus(
    userId: string,
): Promise<string | null> {
    if (!userId?.trim()) {
        throw new Error("[DATABASE] userId não foi definido.");
    }

    const result = await pool.query<{ status: string }>(
        `SELECT status
         FROM bot_status
         WHERE user_id = $1
         LIMIT 1`,
        [userId],
    );

    return result.rows[0]?.status ?? null;
}
