
import { pool } from "./index.js";

export interface RankingMember {
    participantJid: string;
    participantName: string | null;
    messageCount: number;
    gamePoints: number;
}

export async function registerGroupMessage(
    userId: string,
    groupJid: string,
    participantJid: string,
    participantName: string | null,
): Promise<void> {
    if (!userId?.trim()) {
        throw new Error("[RANKING] userId inválido.");
    }

    await pool.query(
        `INSERT INTO group_message_stats (
            user_id,
            group_jid,
            participant_jid,
            participant_name,
            message_count
        )
        VALUES ($1, $2, $3, $4, 1)
        ON CONFLICT (user_id, group_jid, participant_jid)
        DO UPDATE SET
            participant_name = COALESCE(
                EXCLUDED.participant_name,
                group_message_stats.participant_name
            ),
            message_count = group_message_stats.message_count + 1,
            updated_at = NOW()`,
        [userId, groupJid, participantJid, participantName],
    );
}

export async function getTopGroupMembers(
    userId: string,
    groupJid: string,
): Promise<RankingMember[]> {
    if (!userId?.trim()) {
        throw new Error("[RANKING] userId inválido.");
    }

    const result = await pool.query(
        `SELECT
            participant_jid AS "participantJid",
            participant_name AS "participantName",
            message_count AS "messageCount",
            game_points AS "gamePoints"
         FROM group_message_stats
         WHERE user_id = $1
           AND group_jid = $2
         ORDER BY message_count DESC, participant_name ASC
         LIMIT 5`,
        [userId, groupJid],
    );

    return result.rows;
}

export async function getTopGroupMembByPointsers(
    userId: string,
    groupJid: string,
): Promise<RankingMember[]> {
    if (!userId?.trim()) {
        throw new Error("[RANKING] userId inválido.");
    }

    const result = await pool.query(
        `SELECT
            participant_jid AS "participantJid",
            participant_name AS "participantName",
            game_points AS "gamePoints"
         FROM group_message_stats
         WHERE user_id = $1
           AND group_jid = $2
         ORDER BY message_count DESC, participant_name ASC
         LIMIT 5`,
        [userId, groupJid],
    );

    return result.rows;
}

export async function getGroupParticipantName(
    userId: string,
    groupJid: string,
    participantJid: string,
): Promise<string | null> {
    if (!userId?.trim()) {
        throw new Error("[RANKING] userId inválido.");
    }

    const result = await pool.query<{ participant_name: string }>(
        `
        SELECT participant_name
        FROM group_message_stats
        WHERE user_id = $1
          AND group_jid = $2
          AND participant_jid = $3
          AND participant_name IS NOT NULL
          AND participant_name !~ '^[0-9]+$'
        ORDER BY updated_at DESC
        LIMIT 1
        `,
        [userId, groupJid, participantJid],
    );

    return result.rows[0]?.participant_name ?? null;
}

export async function addGamePoints(
    userId: string,
    groupJid: string,
    participantJid: string,
    points: number,
    participantName: string | null = null,
): Promise<void> {
    if (!userId?.trim()) {
        throw new Error("[RANKING] userId inválido.");
    }

    if (!Number.isInteger(points) || points <= 0) {
        throw new Error("[RANKING] Pontuação inválida.");
    }

    // console.log("[RANKING] Registrando pontos:", {
    //     userId,
    //     groupJid,
    //     participantJid,
    //     participantName,
    //     points,
    // });

    await pool.query(
        `INSERT INTO group_message_stats (
            user_id,
            group_jid,
            participant_jid,
            participant_name,
            message_count,
            game_points
        )
        VALUES ($1, $2, $3, $4, 0, $5)
        ON CONFLICT (user_id, group_jid, participant_jid)
        DO UPDATE SET
            participant_name = COALESCE(
                EXCLUDED.participant_name,
                group_message_stats.participant_name
            ),
            game_points = group_message_stats.game_points + EXCLUDED.game_points,
            updated_at = NOW()`,
        [userId, groupJid, participantJid, participantName, points],
    );
}