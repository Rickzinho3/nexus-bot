// mute.ts
import { jidNormalizedUser } from "@whiskeysockets/baileys";
import type { Command } from "../types.js";
import { exigirAdmin } from "../../utils/group.js";
import { getTargetJid } from "../../utils/target.js";
import { getCommandPrefix } from "../../database/settings.js";
import { muteMember } from "../../database/muted-members.js";

const mute: Command = {
    name: "mute",
    description:
        "Apaga tudo que um membro enviar (/mute @membro) ou fecha/abre o grupo (/mute on|off)",
    usage: "mute @membro | mute on | mute off",
    category: "admin",
    permission: "admin",
    aliases: [],

    async execute(ctx) {
        const { sock, args, userId, reply, message } = ctx;
        const opcao = args[0]?.toLowerCase();
        const prefix = await getCommandPrefix(userId);

        // Uso anterior do comando: fecha ou abre o grupo para todos.
        if (opcao === "on" || opcao === "off") {
            const g = await exigirAdmin(ctx);
            if (!g) return;
            if (!g.botAdmin) return void await reply("Preciso ser admin do grupo.");

            await sock.groupSettingUpdate(g.chat, opcao === "on" ? "announcement" : "not_announcement");
            await reply(opcao === "on" ? "🔇 Só admins podem falar." : "🔊 Grupo liberado.");
            return;
        }

        const target = getTargetJid(message);
        if (!target) {
            await reply(
                `Mencione ou responda a mensagem de quem deseja silenciar.\n\nExemplo: ${prefix}mute @membro\n` +
                `Para fechar o grupo para todos: ${prefix}mute on`,
            );
            return;
        }

        const g = await exigirAdmin(ctx);
        if (!g) return;
        if (!g.botAdmin) {
            return void await reply("Preciso ser admin do grupo para apagar as mensagens.");
        }

        const found = g.meta.participants.find((p) =>
            [p.id, p.lid, p.phoneNumber].some(
                (id) => id && jidNormalizedUser(id) === target,
            ),
        );
        if (found?.admin) {
            return void await reply("Não posso silenciar um admin do grupo.");
        }

        // Guardamos todas as identidades do membro (número e LID) para o
        // silêncio valer não importa como o WhatsApp o identifique.
        const identities = new Set<string>([target]);
        for (const id of [found?.id, found?.lid, found?.phoneNumber]) {
            if (id) identities.add(jidNormalizedUser(id));
        }
        const botIds = [sock.user?.id, (sock.user as { lid?: string } | undefined)?.lid]
            .filter((id): id is string => !!id)
            .map((id) => jidNormalizedUser(id));
        if (botIds.some((id) => identities.has(id))) {
            return void await reply("Não posso silenciar a mim mesmo.");
        }

        let added = false;
        for (const identity of identities) {
            added = (await muteMember(userId, g.chat, identity)) || added;
        }

        const mention = `@${target.split("@")[0]}`;
        await reply(
            added
                ? `🔇 ${mention} foi silenciado. Tudo que enviar será apagado.\n\nPara liberar: ${prefix}desmute @membro`
                : `${mention} já está silenciado.`,
            [target],
        );
    },
};

export default mute;
