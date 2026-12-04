
import { pool } from "./index.js";

export interface AddWarningParams {
    userId: string;
    groupJid: string;
    participantJid: string;
    participantName: string;
    reason: string;
    appliedBy?: string;
}

export interface WarningResult {
    warningCount: number;
    maxWarnings: number;
    actionOnLimit: "warn" | "restrict" | "remove";
    expireDays: number;
    message: string;
}

export interface WarningRecord {
    id: string;
    participantName: string;
    reason: string;
    appliedBy: string;
    createdAt: string;
}

export interface WarningHistory {
    warningCount: number;
    maxWarnings: number;
    expireDays: number;
    records: WarningRecord[];
}

async function getGroupWarningInfo(
    userId: string,
    groupJid: string,
) {
    if (!userId?.trim()) {
        throw new Error("[WARNINGS] userId inválido.");
    }

    const result = await pool.query(
        `
        SELECT
            g.id AS "groupId",
            COALESCE(ws.max_warnings, 3) AS "maxWarnings",
            COALESCE(ws.action_on_limit, 'remove') AS "actionOnLimit",
            COALESCE(ws.expire_days, 30) AS "expireDays",
            COALESCE(
                ws.message,
                'Você recebeu uma advertência neste grupo.'
            ) AS message

        FROM groups g

        LEFT JOIN warning_settings ws
            ON ws.group_id = g.id
            AND ws.user_id = g.user_id

        WHERE
            g.user_id = $1
            AND g.group_jid = $2
            AND g.is_active = TRUE

        LIMIT 1
        `,
        [userId, groupJid],
    );

    return result.rows[0] ?? null;
}

export async function addWarning({
    userId,
    groupJid,
    participantJid,
    participantName,
    reason,
    appliedBy = "Nexus Bot",
}: AddWarningParams): Promise<WarningResult | null> {
    if (!userId?.trim()) {
        throw new Error("[WARNINGS] userId inválido.");
    }

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const settingsResult = await client.query(
            `
            SELECT
                g.id AS "groupId",
                COALESCE(ws.max_warnings, 3) AS "maxWarnings",
                COALESCE(ws.action_on_limit, 'remove') AS "actionOnLimit",
                COALESCE(ws.expire_days, 30) AS "expireDays",
                COALESCE(
                    ws.message,
                    'Você recebeu uma advertência neste grupo.'
                ) AS message

            FROM groups g

            LEFT JOIN warning_settings ws
                ON ws.group_id = g.id
                AND ws.user_id = g.user_id

            WHERE
                g.user_id = $1
                AND g.group_jid = $2
                AND g.is_active = TRUE

            LIMIT 1
            `,
            [userId, groupJid],
        );

        const settings = settingsResult.rows[0];

        if (!settings) {
            await client.query("ROLLBACK");
            return null;
        }

        await client.query(
            `
            INSERT INTO warning_records (
                user_id,
                group_id,
                participant_jid,
                participant_name,
                reason,
                applied_by
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            `,
            [
                userId,
                settings.groupId,
                participantJid,
                participantName || "Participante",
                reason,
                appliedBy,
            ],
        );

        const countResult = await client.query(
            `
            SELECT COUNT(*)::INTEGER AS total
            FROM warning_records
            WHERE
                user_id = $1
                AND group_id = $2
                AND participant_jid = $3
                AND (
                    $4 = 0
                    OR created_at >= NOW() - ($4 * INTERVAL '1 day')
                )
            `,
            [
                userId,
                settings.groupId,
                participantJid,
                settings.expireDays,
            ],
        );

        await client.query("COMMIT");

        return {
            warningCount: countResult.rows[0].total,
            maxWarnings: settings.maxWarnings,
            actionOnLimit: settings.actionOnLimit,
            expireDays: settings.expireDays,
            message: settings.message,
        };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

export async function getWarnings(
    userId: string,
    groupJid: string,
    participantJid: string,
): Promise<WarningHistory | null> {
    if (!userId?.trim()) {
        throw new Error("[WARNINGS] userId inválido.");
    }

    const settings = await getGroupWarningInfo(userId, groupJid);

    if (!settings) return null;

    const result = await pool.query(
        `
        SELECT
            id,
            participant_name AS "participantName",
            reason,
            applied_by AS "appliedBy",
            created_at AS "createdAt"
        FROM warning_records
        WHERE
            user_id = $1
            AND group_id = $2
            AND participant_jid = $3
            AND (
                $4 = 0
                OR created_at >= NOW() - ($4 * INTERVAL '1 day')
            )
        ORDER BY created_at DESC
        LIMIT 10
        `,
        [
            userId,
            settings.groupId,
            participantJid,
            settings.expireDays,
        ],
    );

    const countResult = await pool.query(
        `
        SELECT COUNT(*)::INTEGER AS total
        FROM warning_records
        WHERE
            user_id = $1
            AND group_id = $2
            AND participant_jid = $3
            AND (
                $4 = 0
                OR created_at >= NOW() - ($4 * INTERVAL '1 day')
            )
        `,
        [
            userId,
            settings.groupId,
            participantJid,
            settings.expireDays,
        ],
    );

    return {
        warningCount: countResult.rows[0].total,
        maxWarnings: settings.maxWarnings,
        expireDays: settings.expireDays,
        records: result.rows,
    };
}

export async function removeLatestWarning(
    userId: string,
    groupJid: string,
    participantJid: string,
): Promise<{ warning: WarningRecord; remaining: number } | null> {
    if (!userId?.trim()) {
        throw new Error("[WARNINGS] userId inválido.");
    }

    const settings = await getGroupWarningInfo(userId, groupJid);

    if (!settings) return null;

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const result = await client.query(
            `
            DELETE FROM warning_records
            WHERE id = (
                SELECT id
                FROM warning_records
                WHERE
                    user_id = $1
                    AND group_id = $2
                    AND participant_jid = $3
                    AND (
                        $4 = 0
                        OR created_at >= NOW() - ($4 * INTERVAL '1 day')
                    )
                ORDER BY created_at DESC
                LIMIT 1
            )
            RETURNING
                id,
                participant_name AS "participantName",
                reason,
                applied_by AS "appliedBy",
                created_at AS "createdAt"
            `,
            [
                userId,
                settings.groupId,
                participantJid,
                settings.expireDays,
            ],
        );

        if (result.rowCount === 0) {
            await client.query("ROLLBACK");
            return null;
        }

        const countResult = await client.query(
            `
            SELECT COUNT(*)::INTEGER AS total
            FROM warning_records
            WHERE
                user_id = $1
                AND group_id = $2
                AND participant_jid = $3
                AND (
                    $4 = 0
                    OR created_at >= NOW() - ($4 * INTERVAL '1 day')
                )
            `,
            [
                userId,
                settings.groupId,
                participantJid,
                settings.expireDays,
            ],
        );

        await client.query("COMMIT");

        return {
            warning: result.rows[0],
            remaining: countResult.rows[0].total,
        };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}
