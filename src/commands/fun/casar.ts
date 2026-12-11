import type { Command } from "../types.js";
import { getCommandPrefix } from "../../database/settings.js";
import { proposeMarriage } from "../../fun/casamento.js";
import {
    getBotJids,
    getSenderCandidates,
} from "../../fun/participants.js";
import { getTargetJid } from "../../utils/target.js";
import {
    createMarriage,
    deleteMarriageFor,
    getMarriageFor,
    listMarriages,
} from "../../database/marriages.js";

const marriageStore = {
    getMarriageFor,
    listMarriages,
    createMarriage,
    deleteMarriageFor,
};

const casar: Command = {
    name: "casar",
    description: "Pede alguém em casamento no grupo",
    category: "brincadeiras",
    usage: "casar @membro",
    aliases: ["marry"],

    async execute({ sock, userId, jid, message, reply }) {
        const prefix = await getCommandPrefix(userId);
        const targetJid = getTargetJid(message);

        if (!targetJid) {
            await reply(
                "❌ Mencione alguém para pedir em casamento.\n\n" +
                    `Exemplo: ${prefix}casar @membro`,
            );
            return;
        }

        const senderCandidates = getSenderCandidates(message, sock);
        const senderJid = senderCandidates[0] ?? "";

        if (senderCandidates.includes(targetJid)) {
            await reply(
                "💍 Pedir a si mesmo em casamento não vale! Mencione outra pessoa.",
            );
            return;
        }

        if (getBotJids(sock).includes(targetJid)) {
            await reply(
                "🤖 Eu agradeço, mas sou só um bot! Mencione outra pessoa.",
            );
            return;
        }

        const result = await proposeMarriage(
            marriageStore,
            userId,
            jid,
            senderJid,
            targetJid,
            prefix,
        );

        await reply(result.text, result.mentions);
    },
};

export default casar;
