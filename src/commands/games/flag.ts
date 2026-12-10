import { quickReplyButton, sendButtonsMessage } from "../../utils/buttons.ts/buttons.js";
import type { Command } from "../types.js";

const flags = [
    { flag: "🇧🇷", countryName: "Brasil" },
    { flag: "🇺🇸", countryName: "Estados Unidos" },
    { flag: "🇦🇷", countryName: "Argentina" },
    { flag: "🏳️‍🌈", countryName: "LGBT" },
]

const flag: Command = {
    name: "flag",
    description: "Adivinhe a bandeira",
    category: "games",
    usage: "/flag",
    aliases: ["bandeira"],

    async execute({sock, jid, message}){
        await sendButtonsMessage(sock, jid, {
            text: `A banderia é ${flags[Math.floor(Math.random() * 10 + 4)].flag}.`,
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