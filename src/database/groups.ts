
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

interface GroupsCache {
    groups: Set<string>;
    expiresAt: number;
}

const activeGroupsCache = new Map<string, GroupsCache>();

function validateUserId(userId: string): void {
    if (!userId?.trim()) {
        throw new Error("[DATABASE] userId não foi definido.");
    }
}

export async function getDashboardGroups(
    userId: string,
): Promise<DashboardGroup[]> {
    validateUserId(userId);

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
    userId: string,
    whatsappGroups: WhatsAppGroup[],
): Promise<void> {
    validateUserId(userId);
    const groups = Array.from(
        new Map(
            whatsappGroups
                .filter((group) => typeof group.id === "string" && group.id.endsWith("@g.us"))
                .map((group) => [group.id, group]),
        ).values(),
    );
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        for (const group of groups) {
            await client.query(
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

        const groupJids = groups.map((group) => group.id);

        if (groupJids.length > 0) {
            await client.query(
                `UPDATE groups
                 SET is_active = FALSE, updated_at = NOW()
                 WHERE user_id = $1
                   AND is_active = TRUE
                   AND NOT (group_jid = ANY($2::text[]))`,
                [userId, groupJids],
            );
        } else {
            await client.query(
                `UPDATE groups
                 SET is_active = FALSE, updated_at = NOW()
                 WHERE user_id = $1
                   AND is_active = TRUE`,
                [userId],
            );
        }

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }

    activeGroupsCache.delete(userId);

    console.log(
        `[GROUP SYNC] ${groups.length} grupos sincronizados para o usuário ${userId}.`,
    );
}

export async function isDashboardGroupActive(
    userId: string,
    groupJid: string,
): Promise<boolean> {
    validateUserId(userId);

    const cached = activeGroupsCache.get(userId);

    if (cached && Date.now() < cached.expiresAt) {
        return cached.groups.has(groupJid);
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

    const groups = new Set(
        result.rows.map((row) => row.group_jid),
    );

    activeGroupsCache.set(userId, {
        groups,
        expiresAt: Date.now() + 10_000,
    });

    return groups.has(groupJid);
}

export async function setDashboardGroupActive(
    userId: string,
    groupJid: string,
    active: boolean,
    name: string,
    memberCount: number,
): Promise<void> {
    validateUserId(userId);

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

    activeGroupsCache.delete(userId);
}

export async function countGroups(userId: string): Promise<number> {
    validateUserId(userId);
    const result = await pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM groups
         WHERE user_id = $1
           AND is_active = TRUE`,
        [userId],
    );
    return result.rows[0]?.count ?? 0;
}











