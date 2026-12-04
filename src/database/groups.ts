
import { pool } from "./index.js";

export interface DashboardGroup {
    id: string;
    groupJid: string;
    name: string;
    isActive: boolean;
}

interface WhatsAppGroup {
    id: string;
    subject: string;
    participants?: unknown[];
}

export async function getDashboardGroups(): Promise<DashboardGroup[]> {
    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi definido.");
    }

    const result = await pool.query<{
        id: string;
        group_jid: string;
        name: string;
        is_active: boolean;
    }>(
        `SELECT id, group_jid, name, is_active
         FROM groups
         WHERE user_id = $1
         AND is_active = TRUE
         ORDER BY name ASC`,
        [userId],
    );

    return result.rows.map((row) => ({
        id: row.id,
        groupJid: row.group_jid,
        name: row.name,
        isActive: row.is_active,
    }));
}

export async function syncWhatsAppGroups(
    whatsappGroups: WhatsAppGroup[],
): Promise<void> {
    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi definido.");
    }

    for (const group of whatsappGroups) {
        await pool.query(
            `INSERT INTO groups (
                user_id,
                group_jid,
                name,
                member_count
            )
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (user_id, group_jid)
            DO UPDATE SET
                name = EXCLUDED.name,
                member_count = EXCLUDED.member_count,
                updated_at = NOW()`,
            [
                userId,
                group.id,
                group.subject || "Grupo sem nome",
                group.participants?.length ?? 0,
            ],
        );
    }

    console.log(
        `[GROUP SYNC] ${whatsappGroups.length} grupos sincronizados com o Neon.`,
    );
}


const activeGroupsCache = new Map<string, boolean>();
let groupsCacheExpiresAt = 0;

export async function isDashboardGroupActive(
    groupJid: string,
): Promise<boolean> {
    if (Date.now() < groupsCacheExpiresAt) {
        return activeGroupsCache.get(groupJid) ?? false;
    }

    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi definido.");
    }

    const result = await pool.query<{
        group_jid: string;
    }>(
        `SELECT group_jid
         FROM groups
         WHERE user_id = $1
         AND is_active = TRUE`,
        [userId],
    );

    activeGroupsCache.clear();

    for (const row of result.rows) {
        activeGroupsCache.set(row.group_jid, true);
    }

    groupsCacheExpiresAt = Date.now() + 10_000;

    return activeGroupsCache.get(groupJid) ?? false;
}

export async function setDashboardGroupActive(
    groupJid: string,
    active: boolean,
    name: string,
    memberCount: number,
): Promise<void> {
    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi definido.");
    }

    await pool.query(
        `INSERT INTO groups (
            user_id,
            group_jid,
            name,
            member_count,
            is_active
        )
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (user_id, group_jid)
        DO UPDATE SET
            name = EXCLUDED.name,
            member_count = EXCLUDED.member_count,
            is_active = EXCLUDED.is_active,
            updated_at = NOW()`,
        [userId, groupJid, name, memberCount, active],
    );

    activeGroupsCache.clear();
    groupsCacheExpiresAt = 0;
}
