
import type { Command } from "../types.js";
import { getBotStatus } from "../../database/status.js";

const status: Command = {
    name: "status",
    description: "Verifica o status do bot",
    category: "utility",
    aliases: ["sts"],

    async execute({ reply, userId }) {
        const botStatus = await getBotStatus(userId);

        await reply(
            `${botStatus === "online" ? "🟢" : "🔴"} Status do bot: *${botStatus}*`,
        );
    },
};

export default status;
