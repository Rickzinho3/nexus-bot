
import { pool } from "./index.js";

export interface RankingMember {
    participantJid: string;
    participantName: string | null;
    messageCount: number;
}

export async function registerGroupMessage(
    groupJid: string,
    participantJid: string,
    participantName: string | null,
): Promise<void> {
    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi definido.");
    }

    await pool.query(
        `
        INSERT INTO group_message_stats (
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
            updated_at = NOW()
        `,
        [userId, groupJid, participantJid, participantName],
    );
}

export async function getTopGroupMembers(
    groupJid: string,
): Promise<RankingMember[]> {
    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi definido.");
    }

    const result = await pool.query(
        `
        SELECT
            participant_jid AS "participantJid",
            participant_name AS "participantName",
            message_count AS "messageCount"
        FROM group_message_stats
        WHERE user_id = $1
          AND group_jid = $2
        ORDER BY message_count DESC, participant_name ASC
        LIMIT 5
        `,
        [userId, groupJid],
    );

    return result.rows;
}
