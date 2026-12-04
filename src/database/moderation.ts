
import { pool } from "./index.js";

export interface ModerationSettings {
    antiLinkEnabled: boolean;
    allowAllLinks: boolean;
    allowedDomains: string[];
    linkMessage: string;
    linkAction: "delete" | "warn" | "restrict";

    antiSpamEnabled: boolean;
    maxMessages: number;
    intervalSeconds: number;
    repeatedMessages: number;
    restrictionSeconds: number;
    spamAction: "warn" | "delete" | "restrict";
}

export async function getModerationSettings(
    userId: string,
    groupJid: string,
): Promise<ModerationSettings | null> {
    if (!userId?.trim()) {
        throw new Error("[MODERATION] userId inválido.");
    }

    const result = await pool.query<ModerationSettings>(
        `
        SELECT
            ms.anti_link_enabled AS "antiLinkEnabled",
            ms.allow_all_links AS "allowAllLinks",
            ms.allowed_domains AS "allowedDomains",
            ms.link_message AS "linkMessage",
            ms.link_action AS "linkAction",

            ms.anti_spam_enabled AS "antiSpamEnabled",
            ms.max_messages AS "maxMessages",
            ms.interval_seconds AS "intervalSeconds",
            ms.repeated_messages AS "repeatedMessages",
            ms.restriction_seconds AS "restrictionSeconds",
            ms.spam_action AS "spamAction"

        FROM moderation_settings ms

        INNER JOIN groups g
            ON g.id = ms.group_id

        LEFT JOIN group_settings gs
            ON gs.group_id = g.id
            AND gs.user_id = g.user_id

        WHERE
            g.user_id = $1
            AND g.group_jid = $2
            AND g.is_active = TRUE
            AND COALESCE(gs.managed, TRUE) = TRUE

        LIMIT 1
        `,
        [userId, groupJid],
    );

    return result.rows[0] ?? null;
}
