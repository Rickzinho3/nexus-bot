// import { quickReplyButton, sendButtonsMessage } from "../../utils/buttons.ts/buttons.js";
// import { gerarUnicosFisherYates } from "../../utils/fisherYates.js";
// import { getFlag, getFlagID, getFlagName, getFlagsLength } from "../../utils/flags.js";
// import randomNumber from "../../utils/randomNumber.js";
// import type { Command } from "../types.js";

// interface FlagGame {
//     jid: string;
//     correctCountryId: string;
//     options: [];
//     startedAt: number;
//     actve: boolean;
//     winner?: string;
// }

// const flag: Command = {
//     name: "flag",
//     description: "Adivinhe a bandeira",
//     category: "games",
//     usage: "/flag",
//     aliases: ["bandeira"],

//     async execute({sock, jid, message}){
//         const options: number[] = gerarUnicosFisherYates(4, 0, getFlagsLength());
//         // sorteia qual das quatro bandeiras será a correra
//         const correctIndex = randomNumber(0, 3);
//         const correctCountry = options[correctIndex];
//         // embaralha as alternativas para os botões
//         const shuffledOptions = [...options].sort(() => Math.random() - 0.5);

//         await sendButtonsMessage(sock, jid, {
//             text: `A banderia é ${getFlag(correctCountry)}.\n\nValendo 2 pontos, qual é esse país?`,
//             buttons: shuffledOptions.map(index =>
//                 quickReplyButton(getFlagID(index), getFlagName(index))
//             ),
//             quoted: message
//         })
//     }
// };

// export default flag;

import { startFlagGame } from "../../games/flag.js";
import type { Command } from "../types.js";

const flag: Command = {
    name: "flag",
    description: "Adivinhe a bandeira",
    category: "jogos",
    usage: "/flag",
    aliases: ["bandeira"],

    async execute({ sock, userId, jid, message }) {
        await startFlagGame(sock, userId, jid, message);
    },
};

export default flag;
