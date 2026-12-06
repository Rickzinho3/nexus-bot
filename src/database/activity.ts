
import { pool } from "./index.js";

export type ActivityEventType =
    | "message_processed"
    | "link_blocked"
    | "message_removed"
    | "warning_applied"
    | "member_joined"
    | "member_left"
    | "spam_detected"
    | "restriction_applied";

interface LogActivityInput {
    userId: string;
    groupJid: string;
    eventType: ActivityEventType;
    participantName?: string | null;
    description: string;
}

export async function logActivityEvent({
    userId,
    groupJid,
    eventType,
    participantName = null,
    description,
}: LogActivityInput): Promise<void> {
    if (!userId?.trim()) {
        throw new Error("[ACTIVITY] userId inválido.");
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
