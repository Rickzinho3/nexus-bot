import type { Command } from "../types.js";

const owner: Command = {
    name: "owner",
    description: "Verifica se você é o proprietário do bot.",
    category: "admin",
    permission: "owner",

    async execute({ reply }) {
        await reply("Acesso autorizado! Você é o proprietário do Nexus Bot.")
    },
};

export default owner;
