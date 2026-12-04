
import type { WASocket } from "@whiskeysockets/baileys";

import { getWelcomeSettings } from "../database/welcome.js";

interface ParticipantUpdate {
    id: string;
    participants: {
        id: string;
    }[];
    action: "add" | "remove" | "promote" | "demote" | "modify";
}

export async function handleWelcome(
    sock: WASocket,
    userId: string,
    update: ParticipantUpdate,
): Promise<void> {
    if (update.action !== "add") return;

    try {
        const settings = await getWelcomeSettings(userId, update.id);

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

            const destination =
                settings.delivery === "private"
                    ? participantJid
                    : update.id;

            if (settings.imageUrl) {
                await sock.sendMessage(destination, {
                    image: { url: settings.imageUrl },
                    caption: message,
                    mentions: [participantJid],
                });
            } else {
                await sock.sendMessage(destination, {
                    text: message,
                    mentions: [participantJid],
                });
            }

            console.log(
                `[WELCOME] ${participantJid} | Grupo: ${settings.groupName} | Usuário: ${userId}`,
            );
        }
    } catch (error) {
        console.error("[WELCOME] Erro ao enviar boas-vindas:", error);
    }
}
