import type { Command } from "../types.js";
import { getAllCommands } from "../index.js";
import { isGroupAdmin } from "../../handlers/permissions.js";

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

    async execute({ args, message, sock, userId, jid, reply }) {
        const allCommands = getAllCommands();
        let groupAdmin = false;
        try {
            const meta = await sock.groupMetadata(jid);
            groupAdmin = isGroupAdmin(message, sock, meta.participants);
        } catch {
            groupAdmin = false;
        }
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
            );

            return;
        }

        // Menu principal
        if (!requestedCategory) {
            const lines = [
                "🗿 *NEXUS BOT*",
                "",
                "*Os mais usados* 👇",
                "",
                `🖼️ *${prefix}sticker | ${prefix}s* - Na legenda de uma foto e vira *figurinha*`,
                `🔊 *${prefix}sticker | ${prefix}s* num vídeo - Cria uma *figurinha com áudio*`,
                // "🎮 *.forca* - Jogo da forca no grupo",
                "",
                "*Categorias*",
                "🖼️ *Menu figurinhas*",
                "🎉 *Menu brincadeiras*",
                "🎮 *Menu jogos*",
                "🤖 *Menu IA*",
                "🧰 *Menu utilidades*",
            ];

            if (groupAdmin) {
                lines.push("🛡️ *Menu admin*");
            }

            lines.push(
                "ℹ️ *Menu info*",
                "",
                `Use *${prefix}menu <categoria>* para acessar.`,
            );

            await reply(lines.join("\n"));
            return;
        }

        // Menu de categoria
        const category =
            categories[requestedCategory as keyof typeof categories];

        if (!category) {
            await reply(
                "❌ Categoria não encontrada.\n\nUse *.menu* para consultar as categorias disponíveis.",
            );
            return;
        }

        // Restringir categoria administrativa
        if (requestedCategory === "admin" && !groupAdmin) {
            await reply(
                "❌ Você não tem permissão para acessar essa categoria.",
            );
            return;
        }

        // Buscar comandos da categoria
        const categoryCommands = allCommands.filter((command) =>
            category.values.includes(command.category.toLowerCase()),
        );

        const lines = [
            category.title,
            "",
        ];

        if (categoryCommands.length === 0) {
            lines.push("Ainda não há comandos nesta categoria.");
        } else {
            for (const command of categoryCommands) {
                const usage =
                    command.name === "ban"
                        ? `${prefix}ban @membro`
                        : `${prefix}${command.name}`;

                lines.push(
                    `*${usage}* — ${command.description}`,
                );
            }
        }

        await reply(lines.join("\n"));
    },
};

export default menu;
