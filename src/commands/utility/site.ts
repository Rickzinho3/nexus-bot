import { sendButtonsMessage, urlButton } from "../../utils/buttons.ts/buttons.js";
import type { Command } from "../types.js";

const site: Command = {
    name: "site",
    description: "Envia o link do site",
    category: "utility",
    aliases: ["st"],

    async execute({ sock, jid, message }) {
        await sendButtonsMessage(sock, jid, {
            text: "Acesse nosso site 👇\n\n",
            buttons: [urlButton("Abrir Orbit", "https://bot-orbit.space/")],
            quoted: message,
        })
    }
}

export default site
