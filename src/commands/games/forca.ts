import type { Command } from "../../types/command.js";
import { startForcaGame } from "../../games/forca.js";

const command: Command = {
    name: "forca",
    description:
        "Jogo da forca no grupo: chute letras digitando só a letra, ou a palavra inteira para vencer. Máximo de 6 erros; quem completar ganha de 2 a 4 pontos, conforme os erros.",
    category: "jogos",
    usage: "forca",
    permission: "public",

    async execute({ sock, userId, jid, message }) {
        // Argumentos são ignorados: a dificuldade da palavra é sorteada.
        await startForcaGame(sock, userId, jid, message);
    },
};

export default command;
