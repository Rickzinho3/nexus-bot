import { startVelhaGame } from "../../games/velha.js";
import type { Command } from "../types.js";

const velha: Command = {
    name: "velha",
    description:
        "Jogo da velha contra outro membro: sorteia quem é ❌ e quem é ⭕, cada um manda o número da casa na sua vez. Quem fechar uma linha ganha 2 pontos.",
    category: "jogos",
    usage: "velha @membro",

    async execute({ sock, userId, jid, message }) {
        await startVelhaGame(sock, userId, jid, message);
    },
};

export default velha;
