import type { Command } from "../types.js";
import { answerProposal } from "../../fun/casamento.js";
import { getSenderCandidates } from "../../fun/participants.js";
import {
    createMarriage,
    deleteMarriageFor,
    getMarriageFor,
    listMarriages,
} from "../../database/marriages.js";

const marriageStore = {
    getMarriageFor,
    listMarriages,
    createMarriage,
    deleteMarriageFor,
};

const aceito: Command = {
    name: "aceito",
    description: "Aceita um pedido de casamento",
    category: "brincadeiras",
    usage: "aceito",
    aliases: ["aceitar"],

    async execute({ sock, userId, jid, message, reply }) {
        const result = await answerProposal(
            marriageStore,
            userId,
            jid,
            getSenderCandidates(message, sock),
            true,
        );

        await reply(result.text, result.mentions);
    },
};

export default aceito;
