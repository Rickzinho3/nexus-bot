import type { Command } from "../types.js";
import { getCommandPrefix } from "../../database/settings.js";
import {
    parseRoletaChoice,
    roletaMessage,
    roletaUsageMessage,
    spinRoleta,
} from "../../fun/roleta.js";
import { getSenderCandidates } from "../../fun/participants.js";

const roleta: Command = {
    name: "roleta",
    description: "Roleta-russa de mentira (1 em 6)",
    category: "brincadeiras",
    usage: "roleta <1-6>",
    aliases: ["roulette"],

    async execute({ sock, userId, args, message, reply }) {
        const choice = parseRoletaChoice(args);

        if (choice === null) {
            const prefix = await getCommandPrefix(userId);
            await reply(roletaUsageMessage(prefix));
            return;
        }

        const senderJid = getSenderCandidates(message, sock)[0] ?? "";
        const bang = spinRoleta(choice);

        await reply(roletaMessage(senderJid, bang, choice), [senderJid]);
    },
};

export default roleta;
