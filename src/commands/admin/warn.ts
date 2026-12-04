
import type { Command } from "../types.js";
import { addWarning } from "../../database/warnings.js";
import { applyWarningAction } from "../../handlers/warning-actions.js";

async function getParticipantName(
    sock: Parameters<Command["execute"]>[0]["sock"],
    groupJid: string,
    participantJid: string,
): Promise<string> {
    try {
        const metadata = await sock.groupMetadata(groupJid);

        const participant = metadata.participants.find(
            (item) => item.id === participantJid,
        );

        if (participant) {
            const data = participant as typeof participant & {
                name?: string;
                notify?: string;
                verifiedName?: string;
            };

            const name =
                data.name ||
                data.notify ||
                data.verifiedName;

            if (name && !/^\d+$/.test(name)) {
                return name;
            }
        }
    } catch (error) {
        console.error("[WARN] Erro ao buscar nome do participante:", error);
    }

    return "Participante";
}

const warn: Command = {
    name: "warn",
    description: "Adverte um membro do grupo.",
    category: "admin",
    aliases: ["advertir"],
    permission: "owner",

    async execute({ sock, userId, jid, args, message, reply }) {
        if (!jid.endsWith("@g.us")) {
            await reply("Este comando só pode ser usado em grupos.");
            return;
        }

        const participantJid =
            message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0];

        if (!participantJid) {
            await reply("Mencione o membro que deseja advertir.");
            return;
        }

        const reason = args
            .filter((arg) => !arg.startsWith("@"))
            .join(" ")
            .trim();

        if (!reason) {
            await reply(
                "Informe o motivo da advertência.\nExemplo: .warn @membro Flood",
            );
            return;
        }

        const participantName = await getParticipantName(
            sock,
            jid,
            participantJid,
        );

        const result = await addWarning({
            userId,
            groupJid: jid,
            participantJid,
            participantName,
            reason,
            appliedBy: "Dono do bot",
        });

        if (!result) {
            await reply("Não foi possível registrar a advertência.");
            return;
        }

        await reply(
            `⚠️ *Advertência registrada!*\n\n` +
            `Membro: ${participantName}\n` +
            `Motivo: ${reason}\n` +
            `Advertências: ${result.warningCount}/${result.maxWarnings}`,
        );

        await applyWarningAction(
            sock,
            jid,
            participantJid,
            result,
        );
    },
};

export default warn;
