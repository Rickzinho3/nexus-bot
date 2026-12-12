import type { Command } from "../types.js";
import { getCommandPrefix } from "../../database/settings.js";
import { shipMessage } from "../../fun/ship.js";
import {
    canonicalParticipantJid,
    getMentionedJids,
    getSenderCandidates,
    type ParticipantIdentities,
} from "../../fun/participants.js";
import { getTargetJid } from "../../utils/target.js";

const ship: Command = {
    name: "ship",
    description: "Mostra a compatibilidade entre duas pessoas",
    category: "brincadeiras",
    usage: "ship @membro @outromembro",
    aliases: ["compatibilidade"],

    async execute({ sock, userId, jid, message, reply }) {
        const mentions = getMentionedJids(message);
        const senderCandidates = getSenderCandidates(message, sock);
        const senderJid = senderCandidates[0] ?? "";

        let firstJid: string | undefined;
        let secondJid: string | undefined;
        let firstAliases: string[] = [];
        let secondAliases: string[] = [];

        if (mentions.length >= 2) {
            [firstJid, secondJid] = mentions;
        } else if (mentions.length === 1) {
            firstJid = senderJid;
            firstAliases = senderCandidates;
            secondJid = mentions[0];
        } else {
            // Sem menção, vale responder a mensagem de alguém.
            const target = getTargetJid(message);
            if (target) {
                firstJid = senderJid;
                firstAliases = senderCandidates;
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

        // Canonicaliza os dois para o JID de número: quem manda pode vir
        // com número e quem é mencionado como LID (e o contrário quando o
        // outro manda), e o mesmo par tem que dar a mesma porcentagem.
        let participants: ParticipantIdentities[] = [];
        if (jid.endsWith("@g.us")) {
            try {
                participants = (await sock.groupMetadata(jid)).participants;
            } catch {
                participants = [];
            }
        }

        const first = canonicalParticipantJid(
            firstJid,
            participants,
            firstAliases,
        );
        const second = canonicalParticipantJid(
            secondJid,
            participants,
            secondAliases,
        );

        const { text } = shipMessage(first, second);
        await reply(text, [first, second]);
    },
};

export default ship;
