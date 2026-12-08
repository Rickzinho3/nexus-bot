import type { Command } from "../types.js";

const members: Command = {
    name: "members",
    description: "Lista os participantes do grupo",
    category: "admin",
    aliases: ["membros", "usersgroup"],
    permission: "admin",


    async execute({ sock, jid, reply }) {
        const group = await sock.groupMetadata(jid);

        const mentions = group.participants.map(
            (member) => member.id
        );

        const memberList = mentions.map(
            (id) => `@${id.split("@")[0]}`
        );

        await reply(
            `👥 *PARTICIPANTES DO GRUPO* - *Total*: ${mentions.length}\n\n${memberList.join("\n")}`,
            mentions
        );
    },
};

export default members;
