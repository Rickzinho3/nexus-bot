import type { Command } from "../types.js";
import { getCommandPrefix } from "../../database/settings.js";
import { verdadeMessage, pickVerdade } from "../../fun/verdade-desafio-content.js";
import { getTargetJid } from "../../utils/target.js";

const verdade: Command = {
    name: "verdade",
    description: "Manda uma pergunta de verdade para alguém",
    category: "brincadeiras",
    usage: "verdade @membro",
    aliases: ["truth"],

    async execute({ userId, message, reply }) {
        const targetJid = getTargetJid(message);

        if (!targetJid) {
            const prefix = await getCommandPrefix(userId);
            await reply(
                "❌ Mencione alguém para mandar a pergunta de verdade.\n\n" +
                    `Exemplo: ${prefix}verdade @membro`,
            );
            return;
        }

        await reply(verdadeMessage(targetJid, pickVerdade()), [targetJid]);
    },
};

export default verdade;
