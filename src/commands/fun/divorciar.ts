import type { Command } from "../types.js";
import { divorce } from "../../fun/casamento.js";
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

const divorciar: Command = {
    name: "divorciar",
    description: "Encerra o seu casamento neste grupo",
    category: "brincadeiras",
    usage: "divorciar",
    aliases: ["divorcio"],

    async execute({ sock, userId, jid, message, reply }) {
        const result = await divorce(
            marriageStore,
            userId,
            jid,
            getSenderCandidates(message, sock),
        );

        await reply(result.text, result.mentions);
    },
};

export default divorciar;
