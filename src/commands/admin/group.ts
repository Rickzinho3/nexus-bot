
import type { Command } from "../types.js";

import {
    getDashboardGroups,
    setDashboardGroupActive,
} from "../../database/groups.js";

import { getCommandPrefix } from "../../database/settings.js";

const group: Command = {
    name: "group",
    description: "Abre o menu de gerenciamento de grupos",
    category: "admin",
    permission: "owner",
    aliases: ["grupo", "groups"],

    async execute({ reply, sock, userId, jid, args }) {
        const action = args[0]?.toLowerCase();
        const targetJid = args[1] ?? jid;
        const prefix = await getCommandPrefix(userId);

        if (!action) {
            await reply(
                "*GERENCIAMENTO DE GRUPOS*\n\n" +
                `*${prefix}group id* - Mostra o ID deste grupo\n` +
                `*${prefix}group add* - Autoriza o grupo atual\n` +
                `*${prefix}group add <id>* - Autoriza um grupo específico\n` +
                `*${prefix}group remove* - Desativa o grupo atual\n` +
                `*${prefix}group remove <id>* - Desativa um grupo específico\n` +
                `*${prefix}group list* - Lista os grupos autorizados`,
            );
            return;
        }

        switch (action) {
            case "id": {
                await reply(`*ID deste grupo:*\n${jid}`);
                break;
            }

            case "add": {
                const metadata = await sock.groupMetadata(targetJid);

                await setDashboardGroupActive(
                    userId,
                    targetJid,
                    true,
                    metadata.subject || "Grupo sem nome",
                    metadata.participants.length,
                );

                await reply(
                    `Grupo *${metadata.subject}* autorizado com sucesso!`,
                );
                break;
            }

            case "remove": {
                const metadata = await sock.groupMetadata(targetJid);

                await setDashboardGroupActive(
                    userId,
                    targetJid,
                    false,
                    metadata.subject || "Grupo sem nome",
                    metadata.participants.length,
                );

                await reply(
                    `Autorização do grupo *${metadata.subject}* removida.`,
                );
                break;
            }

            case "list": {
                const groups = await getDashboardGroups(userId);

                if (groups.length === 0) {
                    await reply("Nenhum grupo autorizado.");
                    break;
                }

                const groupNames = groups.map(
                    (group, index) => `${index + 1}. ${group.name}`,
                );

                await reply(
                    `*GRUPOS AUTORIZADOS - ${groups.length}*\n\n` +
                    groupNames.join("\n"),
                );

                break;
            }

            default: {
                await reply(
                    `Comando desconhecido. Use ${prefix}group para ver a ajuda.`,
                );
            }
        }
    },
};

export default group;
