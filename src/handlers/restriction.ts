import type { WASocket } from "@whiskeysockets/baileys";

interface ActiveRestriction {
    until: number;
    timer: NodeJS.Timeout;
}

const activeRestrictions = new Map<string, ActiveRestriction>();

export async function restrictGroupTemporarily(
    sock: WASocket,
    groupJid: string,
    seconds: number,
): Promise<void> {
    const durationSeconds = Math.max(1, Math.min(Math.floor(seconds), 86_400));
    const until = Date.now() + durationSeconds * 1_000;
    const current = activeRestrictions.get(groupJid);

    if (current) {
        clearTimeout(current.timer);
    } else {
        await sock.groupSettingUpdate(groupJid, "announcement");
    }

    const timer = setTimeout(() => {
        const active = activeRestrictions.get(groupJid);

        if (!active || active.until !== until) return;

        activeRestrictions.delete(groupJid);
        void sock.groupSettingUpdate(groupJid, "not_announcement").catch(
            (error) => {
                console.error("[MODERATION] Erro ao liberar grupo:", error);
            },
        );
    }, durationSeconds * 1_000);

    activeRestrictions.set(groupJid, { until, timer });
}

