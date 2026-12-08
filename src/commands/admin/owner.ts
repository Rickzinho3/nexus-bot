import type { Command } from "../types.js";
import { getOwnerJids } from "../../handlers/permissions.js";

const owner: Command = {
    name: "owner",
    description: "Verifica se você é o proprietário do bot.",
    category: "admin",
    permission: "owner",
    async execute({ reply }) {
        const configured = getOwnerJids().length > 0;
        await reply(
            "Acesso autorizado! Você é o proprietário do Nexus Bot.\n" +
            `ADMIN_NUMBER configurado: ${configured ? "sim" : "não"}.`,
        );
    },
};

export default owner;
