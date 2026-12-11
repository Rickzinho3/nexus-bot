import type { Command } from "../types.js";
import { getCommandPrefix } from "../../database/settings.js";
import { listCouples } from "../../fun/casamento.js";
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

const casais: Command = {
    name: "casais",
    description: "Lista os casais casados do grupo",
    category: "brincadeiras",
    usage: "casais",
    aliases: ["couples"],

    async execute({ userId, jid, reply }) {
        const prefix = await getCommandPrefix(userId);
        const result = await listCouples(marriageStore, userId, jid, prefix);

        await reply(result.text, result.mentions);
    },
};

export default casais;
