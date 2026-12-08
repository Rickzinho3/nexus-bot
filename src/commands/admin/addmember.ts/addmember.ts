import { getCommandPrefix } from "../../database/settings.js";
import type { Command } from "../types.js";

/**
 * Normaliza o número informado: junta os argumentos e remove
 * tudo que não for dígito.
 */
export function normalizePhoneNumber(args: string[]): string {
    return args.join("").replace(/\D/g, "");
}

/**
 * Valida os dígitos e monta o JID do membro, ou null quando o número
 * não tem entre 10 e 15 dígitos.
 */
export function parseAddMemberNumber(args: string[]): string | null {
    const digits = normalizePhoneNumber(args);
    if (digits.length < 10 || digits.length > 15) {
        return null;
    }
    return `${digits}@s.whatsapp.net`;
}

export const addmember: Command = {
    name: "addmember",
    description: "Adiciona um número ao grupo pelo código do país.",
    category: "admin",
    permission: "admin",
    usage: "addmember [código do país](número)",
    async execute({ sock, userId, jid, args, reply }) {
        const prefix = await getCommandPrefix(userId);
        const memberJid = parseAddMemberNumber(args);

        if (!memberJid) {
            await reply(
                `⚠️ Uso correto: ${prefix}addmember [código do país](número)\nExemplo: ${prefix}addmember 55 11999999999`,
            );
            return;
        }

        try {
            const results = await sock.groupParticipantsUpdate(
                jid,
                [memberJid],
                "add",
            );
            const result = results?.[0] as { status?: unknown } | undefined;
            const status = String(result?.status ?? "");

            if (status === "200") {
                await reply("✅ Membro adicionado ao grupo.");
                return;
            }
            if (status === "403" || status === "404") {
                await reply(
                    "⚠️ Não foi possível adicionar esse número. Ele pode não estar no WhatsApp ou a pessoa pode bloquear a adição por desconhecidos. Nesse caso, envie o link de convite do grupo.",
                );
                return;
            }
            await reply(
                `⚠️ Não foi possível adicionar esse número (código ${status || "desconhecido"}).`,
            );
        } catch (error) {
            const message = error instanceof Error ? error.message : "";
            if (/not-authorized|forbidden|admin/i.test(message)) {
                await reply(
                    "⚠️ O bot precisa ser admin do grupo para adicionar membros.",
                );
                return;
            }
            await reply(
                "⚠️ Não foi possível adicionar esse número. Verifique se o bot é admin do grupo e tente novamente.",
            );
        }
    },
};

export default addmember;
