import { quickReplyButton, sendButtonsMessage } from "../../utils/buttons.ts/buttons.js";
import { gerarUnicosFisherYates } from "../../utils/fisherYates.js";
import { getFlag, getFlagID, getFlagName, getFlagsLength } from "../../utils/flags.js";
import randomNumber from "../../utils/randomNumber.js";
import type { Command } from "../types.js";

interface FlagGame {
    jid: string;
    correctCountryId: string;
    options: [];
    startedAt: number;
    actve: boolean;
    winner?: string;
}

const flag: Command = {
    name: "flag",
    description: "Adivinhe a bandeira",
    category: "games",
    usage: "/flag",
    aliases: ["bandeira"],

    async execute({sock, jid, message}){
        const options: number[] = gerarUnicosFisherYates(4, 0 , getFlagsLength());

        await sendButtonsMessage(sock, jid, {
            text: `A banderia é ${getFlag(options[0])}.\n\nValendo 2 pontos, qual é esse país?`,
            buttons: [
                quickReplyButton(getFlagID(options[0]), getFlagName(options[0])), 
                quickReplyButton(getFlagID(options[1]), getFlagName(options[1])), 
                quickReplyButton(getFlagID(options[2]), getFlagName(options[2])), 
                quickReplyButton(getFlagID(options[3]), getFlagName(options[3]))
            ],
            quoted: message
        })
    }
};

export default flag;