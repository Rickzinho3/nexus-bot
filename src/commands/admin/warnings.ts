
import type { Command } from "../types.js";
import { getWarnings } from "../../database/warnings.js";

const warnings: Command = {
    name: "warnings",
    description: "Consulta as advertências de um membro.",
    category: "admin",
    aliases: ["advertencias", "warns"],
    usage: 'warnings @membro',
    permission: "admin",

    async execute({ userId, jid, message, reply }) {
        if (!jid.endsWith("@g.us")) {
            await reply("Este comando só pode ser usado em grupos.");
            return;
        }

        const participantJid =
            message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0];

        if (!participantJid) {
            await reply("Mencione o membro que deseja consultar.");
            return;
        }

        const result = await getWarnings(
            userId,
            jid,
            participantJid,
        );

        if (!result) {
            await reply("Não foi possível consultar as advertências.");
            return;
        }

        if (result.records.length === 0) {
            await reply("Este membro não possui advertências ativas.");
            return;
        }

        const history = result.records.map((warning, index) => {
            const date = new Date(warning.createdAt).toLocaleString("pt-BR");

            return (
                `\n${index + 1}. ${warning.reason}\n` +
                `   Por: ${warning.appliedBy}\n` +
                `   Data: ${date}`
            );
        });

        await reply(
            `📋 *Histórico de advertências*\n\n` +
            `Membro: @${participantJid.split("@")[0]}\n` +
            `Total: ${result.warningCount}/${result.maxWarnings}\n` +
            `Expiração: ${result.expireDays === 0 ? "Nunca" : `${result.expireDays} dias`}\n\n` +
            `*Registros:*${history.join("\n\n")}`,
            [participantJid],
        );
    },
};

export default warnings;
