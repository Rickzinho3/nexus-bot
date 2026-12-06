
import type { WASocket } from "@whiskeysockets/baileys";

import { getGoodbyeSettings } from "../database/goodbye.js";
import { logActivityEvent } from "../database/activity.js";

interface ParticipantUpdate {
    id: string;
    participants: {
        id: string;
    }[];
    action: "add" | "remove" | "promote" | "demote" | "modify";
}

export async function handleGoodbye(
    sock: WASocket,
    userId: string,
    update: ParticipantUpdate,
): Promise<void> {
    if (update.action !== "remove") return;

    try {
        for (const participant of update.participants) {
            await logActivityEvent({
                userId,
                groupJid: update.id,
                eventType: "member_left",
                participantName: null,
                description: "Participante saiu do grupo",
            });
        }

        const settings = await getGoodbyeSettings(userId, update.id);

        if (
            !settings ||
            !settings.isActive ||
            !settings.managed ||
            !settings.enabled
        ) {
            return;
        }

        for (const participant of update.participants) {
            const participantJid = participant.id;
            const mention = `@${participantJid.split("@")[0]}`;

            const message = settings.message
                .replaceAll("{nome}", mention)
                .replaceAll("{grupo}", settings.groupName);

            if (settings.imageUrl) {
                await sock.sendMessage(update.id, {
                    image: { url: settings.imageUrl },
                    caption: message,
                    mentions: [participantJid],
                });
            } else {
                await sock.sendMessage(update.id, {
                    text: message,
                    mentions: [participantJid],
                });
            }

            console.log(
                `[GOODBYE] ${participantJid} | Grupo: ${settings.groupName} | Usuário: ${userId}`,
            );

        }
    } catch (error) {
        console.error("[GOODBYE] Erro ao enviar despedida:", error);
    }
}
