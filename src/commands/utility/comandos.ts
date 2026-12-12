import { sendButtonsMessage, urlButton } from "../../utils/buttons.ts/buttons.js";
import type { Command } from "../types.js";

const comandos: Command = {
    name: "comandos",
    description: "Envia o link do catálogo de comandos",
    category: "utility",
    aliases: ["cmd"],

    async execute({ sock, jid, message }) {
        await sendButtonsMessage(sock, jid, {
            text: "Acesse o catálogo de comandos do bot:",
            buttons: [
                urlButton(
                    "Acessar catálogo",
                    "https://www.bot-orbit.space/comandos",
                ),
            ],
            quoted: message,
        });
    },
};

export default comandos;
