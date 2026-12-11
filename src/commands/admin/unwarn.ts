
import type { Command } from "../types.js";
import { removeLatestWarning } from "../../database/warnings.js";

const unwarn: Command = {
    name: "unwarn",
    description: "Remove a advertência mais recente de um membro.",
    category: "admin",
    aliases: ["removewarn"],
    usage: 'unwarn @membro',
    permission: "admin",

    async execute({ userId, jid, message, reply }) {
        if (!jid.endsWith("@g.us")) {
            await reply("Este comando só pode ser usado em grupos.");
            return;
        }

        const participantJid =
            message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0];

        if (!participantJid) {
            await reply("Mencione o membro cuja advertência deseja remover.");
            return;
        }

        const result = await removeLatestWarning(
            userId,
            jid,
            participantJid,
        );

        if (!result) {
            await reply("Este membro não possui advertências para remover.");
            return;
        }

        await reply(
            `✅ *Advertência removida!*\n\n` +
            `Membro: @${participantJid.split("@")[0]}\n` +
            `Motivo removido: ${result.warning.reason}\n` +
            `Advertências restantes: ${result.remaining}`,
            [participantJid],
        );
    },
};

export default unwarn;
