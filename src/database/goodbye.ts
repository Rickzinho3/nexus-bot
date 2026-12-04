import { pool } from "./index.js";

export interface GoodbyeSettings {
    groupName: string;
    isActive: boolean;
    managed: boolean;
    enabled: boolean;
    message: string;
    imageUrl: string | null;
}

export async function getGoodbyeSettings(
    groupJid: string,
): Promise<GoodbyeSettings | null> {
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
    }>(
        `SELECT
            g.name AS group_name,
            g.is_active,
            COALESCE(gs.managed, TRUE) AS managed,
            gbs.enabled,
            gbs.message,
            gbs.image_url
         FROM groups g
         LEFT JOIN group_settings gs
            ON gs.group_id = g.id
            AND gs.user_id = g.user_id
         INNER JOIN goodbye_settings gbs
            ON gbs.group_id = g.id
            AND gbs.user_id = g.user_id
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
    };
}
