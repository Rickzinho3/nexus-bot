// mute.ts
import type { Command } from "../types.js";
import { exigirAdmin } from "../../utils/group.js";
import { getCommandPrefix } from "../../database/settings.js";


const mute: Command = {
    name: "mute",
    description: "Fecha ou abre o grupo",
    category: "admin",
    permission: "admin",
    aliases: [],


    async execute(ctx) {
        const { sock, args, userId, reply } = ctx;
        const opcao = args[0]?.toLowerCase();
        const prefix = await getCommandPrefix(userId);


        if (opcao !== "on" && opcao !== "off") return void await reply(`Use: ${prefix}mute on | off`);


        const g = await exigirAdmin(ctx);
        if (!g) return;
        if (!g.botAdmin) return void await reply("Preciso ser admin do grupo.");


        await sock.groupSettingUpdate(g.chat, opcao === "on" ? "announcement" : "not_announcement");
        await reply(opcao === "on" ? "🔇 Só admins podem falar." : "🔊 Grupo liberado.");
    },
};


export default mute;
