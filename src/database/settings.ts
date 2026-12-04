
import { pool } from "./index.js";

let cachedPrefix = ".";
let cacheExpiresAt = 0;

export async function getCommandPrefix(): Promise<string> {
    if (Date.now() < cacheExpiresAt) {
        return cachedPrefix;
    }

    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi definido.");
    }

    try {
        const result = await pool.query<{
            command_prefix: string;
        }>(
            `SELECT command_prefix
             FROM global_settings
             WHERE user_id = $1
             LIMIT 1`,
            [userId],
        );

        const prefix = result.rows[0]?.command_prefix;

        cachedPrefix =
            typeof prefix === "string" && prefix.length > 0
                ? prefix
                : ".";

        cacheExpiresAt = Date.now() + 30_000;

        return cachedPrefix;
    } catch (error) {
        console.error("[SETTINGS] Erro ao buscar prefixo:", error);

        return cachedPrefix;
    }
}
