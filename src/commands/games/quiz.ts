import { startQuizGame } from "../../games/quiz.js";
import type { Command } from "../types.js";

const quiz: Command = {
    name: "quiz",
    description: "Pergunta de conhecimentos gerais",
    category: "jogos",
    usage: "quiz",

    async execute({ sock, userId, jid, message }) {
        await startQuizGame(sock, userId, jid, message);
    },
};

export default quiz;
