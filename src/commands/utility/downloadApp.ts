import { sendButtonsMessage, urlButton } from "../../utils/buttons.ts/buttons.js";
import type { Command } from "../types.js";

const app: Command = {
    name: "app",
    description: "Envia o link para baixar o app",
    category: "utility",
    aliases: ["apk"],

    async execute({ sock, jid, message }) {
        await sendButtonsMessage(sock, jid, {
            text: "Nova versão Orbit V3.0.0 já disponível!\n\nAcesse e baixe 👇",
            buttons: [urlButton("Baixar Orbit", "https://bot-orbit.space/download")],
            quoted: message,
        })
    }
}

export default app
