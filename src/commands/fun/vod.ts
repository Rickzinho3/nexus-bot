import { jidNormalizedUser } from "@whiskeysockets/baileys";
import type { Command } from "../types.js";
import { startVodRound, type VodParticipant } from "../../fun/vod.js";
import { getBotJids } from "../../fun/participants.js";
import randomNumber from "../../utils/randomNumber.js";

const vod: Command = {
    name: "vod",
    description: "Gira a garrafa para verdade ou desafio",
    category: "brincadeiras",
    usage: "vod",
    aliases: ["verdadeoudesafio"],

    async execute({ sock, userId, jid, message, reply }) {
        const metadata = await sock.groupMetadata(jid);
        const botJids = getBotJids(sock);

        const participants: VodParticipant[] = [];
        const seen = new Set<string>();

        for (const participant of metadata.participants) {
            const raw = participant as {
                id: string;
                lid?: string;
                phoneNumber?: string;
            };
            const identityJids = [raw.phoneNumber, raw.id, raw.lid]
                .filter((id): id is string => !!id)
                .map((id) => jidNormalizedUser(id));
            const mentionJid = identityJids[0];

            if (!mentionJid || seen.has(mentionJid)) {
                continue;
            }
            if (identityJids.some((id) => botJids.includes(id))) {
                continue;
            }

            seen.add(mentionJid);
            participants.push({
                mentionJid,
                identityJids: [...new Set(identityJids)],
            });
        }

        if (participants.length === 0) {
            await reply(
                "🍾 Não encontrei participantes para girar a garrafa neste grupo.",
            );
            return;
        }

        const chosen =
            participants[randomNumber(0, participants.length - 1)];

        await startVodRound(sock, userId, jid, message, chosen);
    },
};

export default vod;
