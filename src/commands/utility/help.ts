import type { Command } from "../types.js";
import { getAllCommands } from "../index.js";
import { isGroupAdmin } from "../../handlers/permissions.js";
import { getBotName, getCommandPrefix } from "../../database/settings.js";
import { getBotStatusDetails } from "../../database/status.js";
import { countGroups } from "../../database/groups.js";
import { getWhatsAppConnectedAt } from "../../connection/whatsapp.js";
import { formatDuration } from "../../utils/duration.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export function getBotVersion(): string {
    try {
        const packageJsonPath = join(
            dirname(fileURLToPath(import.meta.url)),
            "..",
            "..",
            "..",
            "package.json",
        );
        const packageJson = JSON.parse(
            readFileSync(packageJsonPath, "utf-8"),
        ) as { version?: unknown };
        return typeof packageJson.version === "string" &&
            packageJson.version.length > 0
            ? packageJson.version
            : "1.0.0";
    } catch {
        return "1.0.0";
    }
}


const categories = {
    figurinhas: {
        title: "🖼️ Figurinhas",
        values: ["figurinhas"],
    },
    brincadeiras: {
        title: '🎉 Brincadeiras',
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
    const normalized = value
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
    if (normalized === "utility") return "utilidades";
    if (normalized === "ai") return "ia";
    return normalized;
}


function matchesCategory(
    command: Command,
    requested: keyof typeof categories,
): boolean {
    const values = categories[requested].values;
    return values.includes(normalize(command.category));
}

export const menu: Command = {
    name: "menu",
    description: "Exibe o menu de comandos.",
    category: "utility",
    aliases: ["help", "ajuda"],
    usage: 'menu <categoria>',
    async execute({ userId, jid, args, reply, message, sock }) {
        const allCommands = getAllCommands();

        let groupAdmin = false;
        try {
            const meta = await sock.groupMetadata(jid);
            groupAdmin = isGroupAdmin(message, sock, meta.participants);
        } catch {
            groupAdmin = false;
        }

        const prefix = await getCommandPrefix(userId);
        const requestedCategory = normalize(args[0] ?? "") || null;
        const botName = await getBotName(userId) ?? "Não encontrado";

        // Menu de informações
        if (requestedCategory === "info") {
            const [statusDetails, groupCount] = await Promise.all([
                getBotStatusDetails(userId),
                countGroups(userId),
            ]);

            const online = statusDetails?.status === "online";
            const connectedAt = getWhatsAppConnectedAt(userId);
            const uptimeMs =
                connectedAt !== null
                    ? Date.now() - connectedAt
                    : process.uptime() * 1000;
            const durationLine = online
                ? `⏱️ *On-line há:* ${formatDuration(uptimeMs)}`
                : `⏱️ *Off-line há:* ${formatDuration(uptimeMs)}`;

            const lines = [
                "ℹ️ *SOBRE O BOT*",
                "",
                `🤖 *Nome:* ${botName}`,
                `📌 *Versão:* ${getBotVersion()}`,
                `🔤 *Prefixo em uso:* ${prefix}`,
                `📶 *Status da conexão:* ${online ? "on-line 🟢" : "off-line 🔴"}`,
                durationLine,
                `👥 *Grupos atendidos:* ${groupCount}`,
                "",
                "⚙️ O gerenciamento completo é feito no painel: https://bot-orbit.space",
                "Ou pelo app que você encontra em https://bot-orbit.space/download",
                "",
                `📖 Use *${prefix}menu* para consultar os comandos disponíveis.`,
            ];
            await reply(lines.join("\n"));

            return;
        }

        // Menu principal
        if (!requestedCategory) {
            const lines = [
                `Bem-vindo(a) ao menu do bot *${botName}:*`,
                "",
                `Ajude o Orbit a continuar crescendo, mande *${prefix}donate <valor>*.`,
                "",
                "*Os mais usados* 👇",
                `🖼️ *${prefix}sticker | ${prefix}s* - Na legenda de uma foto e vira *figurinha*`,
                `🎵 *${prefix}sticker | ${prefix}s* num vídeo - Cria uma *figurinha com áudio*`,
                `🎮 *${prefix}forca* - Jogo da forca no grupo`,
                `🚩 *${prefix}flag* - Adivinhe a banderia`,
                `❓ *${prefix}quiz* - Pergunta de conhecimentos gerais`,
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
          `     ❌ Categoria não encontrada.\nUse *${prefix}menu* para consultar as categorias disponíveis.`,
            );
            return;
        }

        // Restringir categoria administrativa
        if (requestedCategory === "admin" && !groupAdmin) {
            await reply("❌ Você não tem permissão para acessar essa categoria.");
            return;
        }

        // Buscar comandos da categoria
        const categoryCommands = allCommands.filter((command) =>
            matchesCategory(
                command,
                requestedCategory as keyof typeof categories,
            ),
        );

        const lines = [category.title, ""];

        if (categoryCommands.length === 0) {
            lines.push("Ainda não há comandos nesta categoria.");
        } else {
            for (const command of categoryCommands) {
                lines.push(
                    `*${prefix}${command.usage ?? command.name}* — ${command.description}`,
                );
            }
        }

        await reply(lines.join("\n"));
    },
};

export default menu;