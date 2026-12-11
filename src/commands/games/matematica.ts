import { getCommandPrefix } from "../../database/settings.js";
import {
    parseMatematicaLevel,
    startMatematicaGame,
} from "../../games/matematica.js";
import type { Command } from "../types.js";

const matematica: Command = {
    name: "matematica",
    aliases: ["matemática"],
    description: "Desafio de matemática com três níveis de dificuldade",
    category: "jogos",
    usage: "matematica <fácil | médio | difícil>",

    async execute({ sock, userId, jid, args, message, reply }) {
        const level = parseMatematicaLevel(args[0]);

        if (!level) {
            const prefix = await getCommandPrefix(userId);

            await reply(
                "🧮 *Matemática*\n\n" +
                    `Uso: ${prefix}matematica <fácil | médio | difícil>\n\n` +
                    "Níveis:\n" +
                    "• fácil — 20 segundos, valendo 1 ponto\n" +
                    "• médio — 30 segundos, valendo 2 pontos\n" +
                    "• difícil — 45 segundos, valendo 3 pontos",
            );

            return;
        }

        await startMatematicaGame(sock, userId, jid, message, level);
    },
};

export default matematica;
