import type { Command } from "../types.js";

const site: Command = {
    name: "site",
    description: "Envia o link do site",
    category: "utility",
    aliases: ["st"],

    async execute ({ reply }) {
        await reply("🌐 *Nosso site*\n\nhttps://bot-orbit.space/")
    }
}

export default site