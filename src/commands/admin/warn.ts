
import type { Command } from "../types.js";
import { addWarning } from "../../database/warnings.js";
import { getGroupParticipantName } from "../../database/ranking.js";
import { applyWarningAction } from "../../handlers/warning-actions.js";

import { getCommandPrefix } from "../../database/settings.js";

const warn: Command = {
    name: "warn",
    description: "Adverte um membro do grupo.",
    category: "admin",
    aliases: ["advertir"],
    usage: 'warn @membro',
    permission: "admin",

    async execute({ sock, userId, jid, args, message, reply }) {
        if (!jid.endsWith("@g.us")) {
            await reply("Este comando só pode ser usado em grupos.");
            return;
        }

        const participantJid =
            message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
        const prefix = await getCommandPrefix(userId);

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
                `Informe o motivo da advertência.\nExemplo: ${prefix}warn @membro Flood`,
            );
            return;
        }

        let participantName = await getGroupParticipantName(
            userId,
            jid,
            participantJid,
        );

        if (!participantName) {
            try {
                const metadata = await sock.groupMetadata(jid);

                const participant = metadata.participants.find(
                    (item) => item.id === participantJid,
                );

                const data = participant as
                    | (typeof participant & {
                        name?: string;
                        notify?: string;
                        verifiedName?: string;
                    })
                    | undefined;

                const candidate =
                    data?.name ||
                    data?.notify ||
                    data?.verifiedName;

                if (candidate && !/^\d+$/.test(candidate)) {
                    participantName = candidate;
                }
            } catch (error) {
                console.error(
                    "[WARN] Erro ao buscar metadados:",
                    error,
                );
            }
        }

        participantName ??= "Participante";

        const result = await addWarning({
            userId,
            groupJid: jid,
            participantJid,
            participantName,
            reason,
            appliedBy: "Admin",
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
            userId,
            jid,
            participantJid,
            result,
        );
    },
};

export default warn;
