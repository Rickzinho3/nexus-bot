
import type { Command } from "../types.js";
import { getTopGroupMembByPointsers } from "../../database/ranking.js";

const rankjogos: Command = {
    name: "rankjogos",
    description: "Mostra o TOP 5 maiores pontos no grupo.",
    category: "jogos",
    aliases: ['rankgames', 'points'],

    async execute({ userId, jid, reply }) {
        try {
            const members = await getTopGroupMembByPointsers(userId, jid);

            if (members.length === 0) {
                await reply(
                    "🏆 Ainda não existem pontos contabilizadas neste grupo.",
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
                    `${medals[index]} @${participant} - ${member.gamePoints} pontos`,
                );
            });

            lines.push(
                "",
                "*Continuem jogando para subir no ranking 🥸.*",
            );

            await reply(lines.join("\n"), mentions);

        } catch (error) {
            console.error("[RANK] Erro ao consultar ranking:", error);

            await reply(
                "❌ Não consegui consultar o ranking deste grupo.",
            );
        }
    },
};

export default rankjogos;
