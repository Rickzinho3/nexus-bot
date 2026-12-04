
import type { Command } from "../types.js";
import { addWarning } from "../../database/warnings.js";
import { applyWarningAction } from "../../handlers/warning-actions.js";

import { getCommandPrefix } from "../../database/settings.js";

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

        const result = await addWarning({
            userId,
            groupJid: jid,
            participantJid,
            participantName: participantJid.split("@")[0],
            reason,
            appliedBy: "Admin",
        });

        if (!result) {
            await reply("Não foi possível registrar a advertência.");
            return;
        }

        await reply(
            `⚠️ *Advertência registrada!*\n\n` +
            `Membro: @${participantJid.split("@")[0]}\n` +
            `Motivo: ${reason}\n` +
            `Advertências: ${result.warningCount}/${result.maxWarnings}`,
            [participantJid],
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
