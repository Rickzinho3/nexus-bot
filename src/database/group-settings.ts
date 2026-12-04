
import { pool } from "./index.js";

export interface GroupSettings {
    groupId: string;
    managed: boolean;
    enabledFeatures: Record<string, boolean>;
}

export async function getGroupSettings(
    groupJid: string,
): Promise<GroupSettings | null> {
    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi definido.");
    }

    const result = await pool.query<{
        group_id: string;
        managed: boolean;
        enabled_features: Record<string, boolean>;
    }>(
        `SELECT
            g.id AS group_id,
            COALESCE(gs.managed, TRUE) AS managed,
            COALESCE(gs.enabled_features, '{}'::jsonb) AS enabled_features
         FROM groups g
         LEFT JOIN group_settings gs
            ON gs.group_id = g.id
            AND gs.user_id = g.user_id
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
        groupId: settings.group_id,
        managed: settings.managed,
        enabledFeatures: settings.enabled_features,
    };
}
