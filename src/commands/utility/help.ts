

import type { Command } from "../types.js";
import { getAllCommands } from "../index.js";
import { isOwner } from "../../handlers/permissions.js";


import { getCommandPrefix } from "../../database/settings.js";


const categories = {
    figurinhas: {
        title: "🖼️ Figurinhas",
        values: ["figurinhas"],
    },
    brincadeiras: {
        title: "🎉 Brincadeiras",
        values: ["brincadeiras"],
    },
    jogos: {
        title: "🎮 Jogos",
        values: ["jogos"],
    },
    ia: {
        title: "🤖 Inteligência Artificial",
        values: ["ia", "ai"],
    },
    utilidades: {
        title: "🧰 Utilidades",
        values: ["utility", "utilidades"],
    },
    admin: {
        title: "🛡️ Administração",
        values: ["admin"],
    },
};


function normalize(value: string): string {
    return value
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}


const menu: Command = {
    name: "menu",
    description: "Exibe o menu de comandos.",
    category: "utility",
    aliases: ["help", "ajuda"],


    async execute({ args, message, sock, userId, reply }) {
        const allCommands = getAllCommands();
        const owner = isOwner(message, sock);
        const requestedCategory = normalize(args[0] ?? "");
        const prefix = await getCommandPrefix(userId)


        // Menu de informações
        if (requestedCategory === "info") {
            await reply(
                [
                    "ℹ️ *SOBRE O NEXUS BOT*",
                    "",
                    "🤖 Sou um bot para grupos do WhatsApp, com ferramentas, utilidades e diversão.",
                    "",
                    "🔒 Meu funcionamento é restrito aos grupos autorizados pelo proprietário.",
                    "",
                    "📖 Use *.menu* para consultar os comandos disponíveis.",
                ].join("\n"),
