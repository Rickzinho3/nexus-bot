// promote.ts
import type { Command } from "../types.js";
import { mudarCargo } from "../../utils/changeRole.js";


const promote: Command = {
    name: "promote",
    description: "Promove um membro a admin",
    category: "admin",
    permission: "admin",
    usage: 'promote @membro',
    aliases: [],


    async execute(ctx) {
        await mudarCargo(ctx, "promote");
    },
};


export default promote;
