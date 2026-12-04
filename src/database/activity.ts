import { pool } from "./index.js";

export type ActivityEventType =
    | "message_processed"
    | "link_blocked"
    | "message_removed"
    | "warning_applied"
    | "member_joined"
    | "member_left";

interface LogActivityInput {
    groupJid: string;
    eventType: ActivityEventType;
    participantName?: string | null;
    description: string;
}

/**
 * Registra um evento na tabela activity_logs vinculado a um grupo ativo do usuário.
 */
export async function logActivityEvent({
    groupJid,
    eventType,
    participantName = null,
    description,
}: LogActivityInput): Promise<void> {
    const userId = process.env.NEXUS_USER_ID;

    if (!userId) {
        throw new Error("NEXUS_USER_ID não foi definido.");
    }

    await pool.query(
        `INSERT INTO activity_logs (
            user_id,
            group_id,
            event_type,
            participant_name,
            description
        )
        SELECT
            $1,
            g.id,
            $3,
            $4,
            $5
        FROM groups g
        WHERE g.user_id = $1
          AND g.group_jid = $2
          AND g.is_active = TRUE
        LIMIT 1`,
        [userId, groupJid, eventType, participantName, description],
    );
}
