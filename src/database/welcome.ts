
import { pool } from "./index.js";

export interface WelcomeSettings {
    groupName: string;
    isActive: boolean;
    managed: boolean;
    enabled: boolean;
    message: string;
    imageUrl: string | null;
    delivery: "group" | "private";
}

export async function getWelcomeSettings(
    groupJid: string,
): Promise<WelcomeSettings | null> {
    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi definido.");
    }

    const result = await pool.query<{
        group_name: string;
        is_active: boolean;
        managed: boolean;
        enabled: boolean;
        message: string;
        image_url: string | null;
        delivery: string;
    }>(
        `SELECT
            g.name AS group_name,
            g.is_active,
            COALESCE(gs.managed, TRUE) AS managed,
            ws.enabled,
            ws.message,
            ws.image_url,
            ws.delivery
         FROM groups g
         LEFT JOIN group_settings gs
            ON gs.group_id = g.id
            AND gs.user_id = g.user_id
         INNER JOIN welcome_settings ws
            ON ws.group_id = g.id
            AND ws.user_id = g.user_id
         WHERE g.user_id = $1
            AND g.group_jid = $2
         LIMIT 1`,
        [userId, groupJid],
    );

    const settings = result.rows[0];

    if (!settings) {
        return null;
    }

    return {
        groupName: settings.group_name,
        isActive: settings.is_active,
        managed: settings.managed,
        enabled: settings.enabled,
        message: settings.message,
        imageUrl: settings.image_url,
        delivery: settings.delivery === "private" ? "private" : "group",
    };
}
