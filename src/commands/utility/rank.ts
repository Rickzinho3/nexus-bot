
import type { Command } from "../types.js";
import { getTopGroupMembers } from "../../database/ranking.js";

const rank: Command = {
    name: "rank",
    description: "Mostra o TOP 5 de mensagens do grupo.",
    category: "utility",
    aliases: ["ranking", "top"],

    async execute({ jid, reply }) {
        try {
            const members = await getTopGroupMembers(jid);

            if (members.length === 0) {
                await reply(
                    "🏆 Ainda não existem mensagens contabilizadas neste grupo.",
                );
                return;
            }

            const medals = ["🥇", "🥈", "🥉", "🏅", "🏅"];

            const mentions = members.map(
                (member) => member.participantJid,
            );

            const lines = [
                "🏆 *RANKING DO GRUPO*",
                "",
            ];

            members.forEach((member, index) => {
                const participant = member.participantJid.split("@")[0];

                lines.push(
                    `${medals[index]} @${participant} - ${Number(member.messageCount).toLocaleString("pt-BR")} mensagens`,
                );
            });

            lines.push(
                "",
                "*Continuem participando para subir no ranking 🥸.*",
            );

            await reply(
                lines.join("\n"),
                mentions,
            );

        } catch (error) {
            console.error("[RANK] Erro ao consultar ranking:", error);

            await reply(
                "❌ Não consegui consultar o ranking deste grupo.",
            );
        }
    },
};

export default rank;
