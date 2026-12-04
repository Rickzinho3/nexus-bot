import type { Command } from "../types.js";

const site: Command = {
    name: "site",
    description: "Envia o link do site",
    category: "utility",
    aliases: ["st"],

    async execute ({ reply }) {
        await reply("🌐 *Nosso site*\n\nhttps://v0-central-nexus-bot.vercel.app/")
    }
}

export default site