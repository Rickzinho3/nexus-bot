// tagall.ts
import type { Command } from "../types.js";
import { exigirAdmin } from "../../utils/group.js";


const tagall: Command = {
    name: "tagall",
    description: "Menciona todos do grupo",
    category: "admin",
    permission: "admin",
    usage: 'tagall <mensagem>',
    aliases: [],


    async execute(ctx) {
        const g = await exigirAdmin(ctx);
        if (!g) return;


        const ids = g.meta.participants.map((p) => p.id);
        const aviso = ctx.args.join(" ") || "Atenção, pessoal!";
        const lista = ids.map((id) => `@${id.split("@")[0]}`).join("\n");


        await ctx.sock.sendMessage(g.chat, { text: `📢 ${aviso}\n\n${lista}`, mentions: ids });
    },
};


export default tagall;
