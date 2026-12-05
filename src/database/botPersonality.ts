import { pool } from "./index.js";

const DEFAULT_BOT_PERSONALITY =
    "Sem preferências adicionais.";

export async function getBotPersonality(
    userId: string,
): Promise<string> {
    if (!userId?.trim()) {
        throw new Error("[SETTINGS] userId inválido.");
    }

    try {
        const result = await pool.query<{
            bot_personality: string | null;
        }>(
            `SELECT bot_personality
             FROM global_settings
             WHERE user_id = $1
             LIMIT 1`,
            [userId],
        );

        return result.rows[0]?.bot_personality?.trim()
            || DEFAULT_BOT_PERSONALITY;

    } catch (error) {
        console.error(
            `[SETTINGS] Erro ao buscar personalidade (${userId}):`,
            error,
        );

        return DEFAULT_BOT_PERSONALITY;
    }
}