import type { Command } from "../types.js";
import { roletaMessage, spinRoleta } from "../../fun/roleta.js";
import { getSenderCandidates } from "../../fun/participants.js";

const roleta: Command = {
    name: "roleta",
    description: "Roleta-russa de mentira (1 em 6)",
    category: "brincadeiras",
    usage: "roleta",
    aliases: ["roulette"],

    async execute({ sock, message, reply }) {
        const senderJid = getSenderCandidates(message, sock)[0] ?? "";
        const bang = spinRoleta();

        await reply(roletaMessage(senderJid, bang), [senderJid]);
    },
};

export default roleta;
