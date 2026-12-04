import type { Command } from "../types.js";
import { getBotStatus } from "../../database/status.js";

const status: Command = {
    name: "status",
    description: "Verifica o status do bot",
    category: "utility",
    aliases: ["sts"],

    async execute ({ reply }) {
        const status = await getBotStatus();
        await reply(`${status === "online" ? "🟢" : "🔴"} Status do bot: *${status}*`);
    }
}


export default status;