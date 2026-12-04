import type { Command } from "../types.js";

const ping: Command = {
    name: "ping",
    description: "Verifica se o bot está online",
    category: "utility",
    aliases: ["p"],

    async execute({ reply }) {
        await reply("🔗*Conexão estabelecida*\nEstou operacional.");
    },
};


export default ping;