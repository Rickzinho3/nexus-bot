import { sendButtonsMessage, urlButton } from "../../utils/buttons.ts/buttons.js";
import type { Command } from "../types.js";

const site: Command = {
    name: "site",
    description: "Envia o link do site",
    category: "utility",
    aliases: ["st"],

    async execute({ sock, jid, message }) {
        await sendButtonsMessage(sock, jid, {
            text: "🌐 *Nosso site*\n\nhttps://bot-orbit.space/",
            buttons: [urlButton("Abrir site 🌐", "https://bot-orbit.space/")],
            quoted: message,
        })
    }
}

export default site
