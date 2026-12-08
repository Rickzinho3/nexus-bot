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
    if (!groupJid?.trim()) {
        throw new Error("[MODERATION] groupJid inválido.");
    }

    const result = await pool.query<ModerationSettings>(
        `SELECT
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
        JOIN groups g ON g.id = ms.group_id
        LEFT JOIN group_settings gs ON gs.group_id = g.id
        WHERE g.user_id = $1
            AND g.group_jid = $2
            AND COALESCE(gs.managed, TRUE) = TRUE
        LIMIT 1`,
        [userId, groupJid],
    );

    return result.rows[0] ?? null;
}

export interface GroupRow {
    id: string;
    user_id: string;
    group_jid: string;
    group_name: string | null;
    is_active: boolean;
    created_at: string;
    updated_at: string;
}

export async function getOrCreateGroup(
    userId: string,
    groupJid: string,
    groupName: string | null = null,
): Promise<GroupRow> {
    if (!userId?.trim()) {
        throw new Error("[MODERATION] userId inválido.");
    }
    if (!groupJid?.trim()) {
        throw new Error("[MODERATION] groupJid inválido.");
    }

    const existing = await pool.query<GroupRow>(
        "SELECT * FROM groups WHERE user_id = $1 AND group_jid = $2 LIMIT 1",
        [userId, groupJid],
    );

    if (existing.rows[0]) {
        return existing.rows[0];
    }

    await pool.query(
        `INSERT INTO groups (
            user_id,
            group_jid,
            group_name,
            is_active
        )
        VALUES ($1, $2, $3, TRUE)
        ON CONFLICT (user_id, group_jid)
        DO NOTHING`,
        [userId, groupJid, groupName],
    );

    const created = await pool.query<GroupRow>(
        "SELECT * FROM groups WHERE user_id = $1 AND group_jid = $2 LIMIT 1",
        [userId, groupJid],
    );

    if (!created.rows[0]) {
        throw new Error("[MODERATION] Não foi possível criar o grupo.");
    }

    return created.rows[0];
}

export type ModerationFlagUpdate = {
    antiLinkEnabled?: boolean;
    antiSpamEnabled?: boolean;
};

/**
 * Altera só uma flag de moderação do grupo, criando a linha de
 * moderation_settings com os padrões quando ela ainda não existe.
 */
export async function setModerationFlag(
    userId: string,
    groupJid: string,
    flag: ModerationFlagUpdate,
): Promise<void> {
    if (!userId?.trim()) {
        throw new Error("[MODERATION] userId inválido.");
    }
    if (!groupJid?.trim()) {
        throw new Error("[MODERATION] groupJid inválido.");
    }

    const group = await getOrCreateGroup(userId, groupJid);

    await pool.query(
        `INSERT INTO moderation_settings (
            user_id,
            group_id,
            anti_link_enabled,
            anti_spam_enabled
        )
        VALUES ($1, $2, COALESCE($3, FALSE), COALESCE($4, FALSE))
        ON CONFLICT (group_id)
        DO UPDATE SET
            anti_link_enabled = COALESCE($3, moderation_settings.anti_link_enabled),
            anti_spam_enabled = COALESCE($4, moderation_settings.anti_spam_enabled),
            updated_at = NOW()`,
        [userId, group.id, flag.antiLinkEnabled ?? null, flag.antiSpamEnabled ?? null],
    );
}
