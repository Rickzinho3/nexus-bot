import type { Command } from "../types.js";
import { getCommandPrefix } from "../../database/settings.js";

const ban: Command = {
    name: "ban",
    description: "Remove um membro do grupo",
    category: "admin",
    aliases: ["kick", "remover"],
    permission: "admin",
    usage: "ban @membro",

    async execute({ sock, jid, message, userId, reply }) {
        // Verifica se existe uma menção
        const mentions =
            message.message?.extendedTextMessage?.contextInfo?.mentionedJid ?? [];
        const prefix = await getCommandPrefix(userId);

        if (mentions.length === 0) {
            await reply(`❌ Mencione alguém para remover do grupo.\n\nExemplo: ${prefix}ban @membro`);
            return;
        }

        const participants = [...new Set(mentions)];

        try {
            await sock.groupParticipantsUpdate(
                jid,
                participants,
                "remove",
            );

            await reply(
                `✅ ${participants.length > 1 ? "Membros removidos" : "Membro removido"} com sucesso.`,
            );
        } catch (error) {
            console.error("[BAN] Erro ao remover membro:", error);

            await reply(
                "❌ Não consegui remover o membro. Verifique se sou administrador do grupo e se tenho permissão para remover esse participante.",
            );
        }
    },
};

export default ban;
