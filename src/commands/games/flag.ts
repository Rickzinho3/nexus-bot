import { quickReplyButton, sendButtonsMessage } from "../../utils/buttons.ts/buttons.js";
import { getFlag, getFlagsLength } from "../../utils/flags.js";
import randomNumber from "../../utils/randomNumber.js";
import type { Command } from "../types.js";

const flag: Command = {
    name: "flag",
    description: "Adivinhe a bandeira",
    category: "games",
    usage: "/flag",
    aliases: ["bandeira"],

    async execute({sock, jid, message}){
        await sendButtonsMessage(sock, jid, {
            text: `A banderia é ${getFlag(randomNumber(0, getFlagsLength()))}.\n\nValendo 2 pontos, qual é esse país?`,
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