
import { pool } from "./index.js";

interface PrefixCache {
    prefix: string;
    expiresAt: number;
}

const prefixCache = new Map<string, PrefixCache>();

export async function getCommandPrefix(userId: string): Promise<string> {
    if (!userId?.trim()) {
        throw new Error("[SETTINGS] userId inválido.");
    }

    const cached = prefixCache.get(userId);

    if (cached && Date.now() < cached.expiresAt) {
        return cached.prefix;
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

        const commandPrefix =
            typeof prefix === "string" && prefix.length > 0
                ? prefix
                : ".";

        prefixCache.set(userId, {
            prefix: commandPrefix,
            expiresAt: Date.now() + 30_000,
        });

        return commandPrefix;
    } catch (error) {
        console.error(`[SETTINGS] Erro ao buscar prefixo (${userId}):`, error);

        return cached?.prefix ?? ".";
    }
}

export async function getBotPersonality(userId: string): Promise<string | undefined> {
    if (!userId?.trim()) {
        throw new Error("[SETTINGS] userId inválido.");
    }

    // const cached = prefixCache.get(userId);

    // if (cached && Date.now() < cached.expiresAt) {
    //     return cached.prefix;
    // }

    try {
        const result = await pool.query<{
            bot_personality: string;
        }>(
            `SELECT bot_personality
             FROM global_settings
             WHERE user_id = $1
             LIMIT 1`,
            [userId],
        );

        const botPersonality = result.rows[0]?.bot_personality;

        return botPersonality;
    } catch (error) {
        console.error(`[SETTINGS] Erro ao buscar personalidade do bot do usuário -> (${userId}):`, error);
    }
}

export async function getBotName(userId: string): Promise<string | undefined> {
    if (!userId?.trim()) {
        throw new Error("[SETTINGS] userId inválido.");
    }

    try {
        const result = await pool.query<{
            bot_name: string
        }>(
            `SELECT bot_name
            FROM global_settings
            WHERE user_id = $1
            LIMIT 1`,
            [userId],
        )

        const botName = result.rows[0]?.bot_name;

        return botName
    } catch (error) {
        console.log("[SETTINGS] Erro ao buscar nome do bot");
    }
}