import { quickReplyButton, sendButtonsMessage } from "../../utils/buttons.ts/buttons.js";
import randomNumber from "../../utils/randomNumber.js";
import type { Command } from "../types.js";

const flags = [
    { id: "0", flag: "🇧🇷", countryName: "Brasil" },
    { id: "1", flag: "🇺🇸", countryName: "Estados Unidos" },
    { id: "2", flag: "🇦🇷", countryName: "Argentina" },
    { id: "3", flag: "🇫🇷", countryName: "França" },
]

const flag: Command = {
    name: "flag",
    description: "Adivinhe a bandeira",
    category: "games",
    usage: "/flag",
    aliases: ["bandeira"],

    async execute({sock, jid, message}){
        await sendButtonsMessage(sock, jid, {
            text: `A banderia é ${flags[randomNumber(0, 3)].flag}.`,
            buttons: [
                quickReplyButton("opc1", "Bandeira 1"), 
                quickReplyButton("opc2", "Bandeira 2"), 
                quickReplyButton("opc3", "Bandeira 3"), 
                quickReplyButton("opc4", "Bandeira 4")],
            quoted: message
        })
    }
};

export default flag;