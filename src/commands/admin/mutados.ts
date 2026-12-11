import { jidNormalizedUser } from "@whiskeysockets/baileys";
import type { Command } from "../types.js";
import { exigirAdmin } from "../../utils/group.js";
import { getCommandPrefix } from "../../database/settings.js";
import { listMutedMembers } from "../../database/muted-members.js";

const mutados: Command = {
    name: "mutados",
    description: "Lista quem está silenciado no grupo",
    category: "admin",
    permission: "admin",
    aliases: ["silenciados", "muted"],

    async execute(ctx) {
        const { userId, reply } = ctx;
        const g = await exigirAdmin(ctx);
        if (!g) return;

        const stored = await listMutedMembers(userId, g.chat);

        // Cada membro é guardado com número e LID; agrupamos por pessoa para
        // listar cada um uma vez só, preferindo o número de telefone.
        const people = new Map<string, string>();
        for (const jid of stored) {
            const found = g.meta.participants.find((p) =>
                [p.id, p.lid, p.phoneNumber].some(
                    (id) => id && jidNormalizedUser(id) === jid,
                ),
            );
            const preferred = jidNormalizedUser(
                found?.phoneNumber ?? found?.id ?? jid,
            );
            people.set(found ? jidNormalizedUser(found.id) : jid, preferred);
        }

        if (people.size === 0) {
            return void await reply("🔊 Ninguém está silenciado neste grupo.");
        }

        const jids = [...people.values()];
        const prefix = await getCommandPrefix(userId);
        await reply(
            [
                `🔇 *Silenciados (${jids.length})*`,
                "",
                ...jids.map((jid) => `• @${jid.split("@")[0]}`),
                "",
                `Para liberar: ${prefix}desmute @membro`,
            ].join("\n"),
            jids,
        );
    },
};

export default mutados;
