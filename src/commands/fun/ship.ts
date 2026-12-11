import type { Command } from "../types.js";
import { getCommandPrefix } from "../../database/settings.js";
import { shipMessage } from "../../fun/ship.js";
import {
    getMentionedJids,
    getSenderCandidates,
} from "../../fun/participants.js";
import { getTargetJid } from "../../utils/target.js";

const ship: Command = {
    name: "ship",
    description: "Mostra a compatibilidade entre duas pessoas",
    category: "brincadeiras",
    usage: "ship @membro @outromembro",
    aliases: ["compatibilidade"],

    async execute({ sock, userId, message, reply }) {
        const mentions = getMentionedJids(message);
        const senderJid = getSenderCandidates(message, sock)[0] ?? "";

        let firstJid: string | undefined;
        let secondJid: string | undefined;

        if (mentions.length >= 2) {
            [firstJid, secondJid] = mentions;
        } else if (mentions.length === 1) {
            firstJid = senderJid;
            secondJid = mentions[0];
        } else {
            // Sem menção, vale responder a mensagem de alguém.
            const target = getTargetJid(message);
            if (target) {
                firstJid = senderJid;
                secondJid = target;
            }
        }

        if (!firstJid || !secondJid) {
            const prefix = await getCommandPrefix(userId);
            await reply(
                "❌ Mencione uma ou duas pessoas para fazer o ship.\n\n" +
                    `Exemplo: ${prefix}ship @membro @outromembro`,
            );
            return;
        }

        const { text } = shipMessage(firstJid, secondJid);
        await reply(text, [firstJid, secondJid]);
    },
};

export default ship;
