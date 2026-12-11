// demote.ts
import type { Command } from "../types.js";
import { mudarCargo } from "../../utils/changeRole.js";


const demote: Command = {
    name: "demote",
    description: "Remove o cargo de admin de um membro",
    category: "admin",
    permission: "admin",
    usage: 'demote @membro',
    aliases: [],


    async execute(ctx) {
        await mudarCargo(ctx, "demote");
    },
};


export default demote;
