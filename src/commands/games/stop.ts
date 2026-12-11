import { stopActiveGame } from "../../games/active-game.js";
import type { Command } from "../types.js";

const stop: Command = {
    name: "stop",
    description: "Para a partida de jogo atual",
    category: "jogos",
    usage: "stop",

    async execute({ sock, userId, jid, message }) {
        const stopped = stopActiveGame(userId, jid);

        await sock.sendMessage(
            jid,
            {
                text: stopped
                    ? "🛑 Partida encerrada. Ninguém ganhou pontos."
                    : "Não há nenhuma partida de jogo em andamento.",
            },
            { quoted: message },
        );
    },
};

export default stop;
