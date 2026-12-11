import type { Command } from "../types.js";
import { getCommandPrefix } from "../../database/settings.js";
import { desafioMessage, pickDesafio } from "../../fun/verdade-desafio-content.js";
import { getTargetJid } from "../../utils/target.js";

const desafio: Command = {
    name: "desafio",
    description: "Manda um desafio para alguém",
    category: "brincadeiras",
    usage: "desafio @membro",
    aliases: ["dare"],

    async execute({ userId, message, reply }) {
        const targetJid = getTargetJid(message);

        if (!targetJid) {
            const prefix = await getCommandPrefix(userId);
            await reply(
                "❌ Mencione alguém para mandar o desafio.\n\n" +
                    `Exemplo: ${prefix}desafio @membro`,
            );
            return;
        }

        await reply(desafioMessage(targetJid, pickDesafio()), [targetJid]);
    },
};

export default desafio;
