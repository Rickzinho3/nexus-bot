import { StatusData } from "@whiskeysockets/baileys";
import { pool } from "./index.js";

export async function updateBotStatus(
    status: "online" | "offline",
): Promise<void> {
    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi definido.");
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

    console.log(`[DATABASE] Status do bot: ${status}`);
}

export async function getBotStatus(): Promise<string | null> {
    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi encontrado.")
    }

    const result = await pool.query<{status: string}>(
        `SELECT status
         FROM bot_status
         WHERE user_id = $1
         LIMIT 1`,
         [userId],
    );

    const status = result.rows[0]?.status ?? null;

    console.log(`[DATABASE] Status: ${status ?? "Nã o encontrado"}`);

    return status;
}