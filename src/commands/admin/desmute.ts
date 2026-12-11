import { jidNormalizedUser } from "@whiskeysockets/baileys";
import type { Command } from "../types.js";
import { exigirAdmin } from "../../utils/group.js";
import { getTargetJid } from "../../utils/target.js";
import { getCommandPrefix } from "../../database/settings.js";
import { unmuteMember } from "../../database/muted-members.js";

const desmute: Command = {
    name: "desmute",
    description: "Deixa um membro silenciado falar de novo",
    usage: "desmute @membro",
    category: "admin",
    permission: "admin",
    aliases: ["unmute"],

    async execute(ctx) {
        const { userId, reply, message } = ctx;
        const prefix = await getCommandPrefix(userId);

        const target = getTargetJid(message);
        if (!target) {
            return void await reply(
                `Mencione ou responda a mensagem de quem deseja liberar.\n\nExemplo: ${prefix}desmute @membro`,
            );
        }

        const g = await exigirAdmin(ctx);
        if (!g) return;

        const found = g.meta.participants.find((p) =>
            [p.id, p.lid, p.phoneNumber].some(
                (id) => id && jidNormalizedUser(id) === target,
            ),
        );
        const identities = new Set<string>([target]);
        for (const id of [found?.id, found?.lid, found?.phoneNumber]) {
            if (id) identities.add(jidNormalizedUser(id));
        }

        let removed = false;
        for (const identity of identities) {
            removed = (await unmuteMember(userId, g.chat, identity)) || removed;
        }

        const mention = `@${target.split("@")[0]}`;
        await reply(
            removed
                ? `🔊 ${mention} pode falar de novo.`
                : `${mention} não está silenciado.`,
            [target],
        );
    },
};

export default desmute;
