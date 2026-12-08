import type { Command } from "../types.js";
import { getAllCommands } from "../index.js";
import { isGroupAdmin } from "../../handlers/permissions.js";
import { getCommandPrefix } from "../../database/settings.js";
import { getBotStatusDetails } from "../../database/status.js";
import { countGroups } from "../../database/groups.js";
import { getWhatsAppConnectedAt } from "../../connection/whatsapp.js";
import { formatDuration } from "../../utils/duration.js";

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
    async execute({ userId, jid, args, reply, message, sock }) {
        const prefix = await getCommandPrefix(userId);

        const requestedCategory = args[0]?.toLowerCase() || null;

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
                : statusDetails?.last_seen
                  ? `⏱️ *Off-line há:* ${formatDuration(Date.now() - new Date(statusDetails.last_seen).getTime())}`
                  : null;
            const lines = [
                "ℹ️ *SOBRE O BOT*",
                "",
                "🤖 *Nome:* Nexus Bot",
                "📌 *Versão:* 1.0.0",
                `🔤 *Prefixo em uso:* ${prefix}`,
                `📶 *Status da conexão:* ${online ? "on-line 🟢" : "off-line 🔴"}`,
            ];
            if (durationLine) {
                lines.push(durationLine);
            }
            lines.push(
                `👥 *Grupos atendidos:* ${groupCount}`,
                "",
                "⚙️ O gerenciamento completo é feito no painel: https://nexus-bot-central.vercel.app",
                "",
                `📖 Use *${prefix}menu* para consultar os comandos disponíveis.`,
            );
            await reply(lines.join("\n"));

            return;
        }

        const matchedCategory =
            requestedCategory && requestedCategory in categories
                ? (requestedCategory as keyof typeof categories)
                : null;

        if (requestedCategory && !matchedCategory) {
            await reply(
                `⚠️ Categoria inválida.\nUse *${prefix}menu* para consultar as categorias disponíveis.`,
            );
            return;
        }

        const commands = getAllCommands().filter(
            (command) => !matchedCategory || matchesCategory(command, matchedCategory),
        );

        const inGroup = jid.endsWith("@g.us");
        let senderIsGroupAdmin = false;
        if (inGroup && sock) {
            try {
                const groupMetadata = await sock.groupMetadata(jid);
                senderIsGroupAdmin = isGroupAdmin(
                    message,
                    sock,
                    groupMetadata.participants,
                );
            } catch {
                senderIsGroupAdmin = false;
            }
        }
        const showAdminCommands = !inGroup || senderIsGroupAdmin;

        const visibleCommands = commands.filter(
            (command) => command.permission !== "admin" || showAdminCommands,
        );

        const sections = Object.entries(categories)
            .map(([key, category]) => ({
                key: key as keyof typeof categories,
                category,
                commands: visibleCommands.filter((command) =>
                    matchesCategory(command, key as keyof typeof categories),
                ),
            }))
            .filter(
                (section) =>
                    section.commands.length > 0 &&
                    (!matchedCategory || section.key === matchedCategory),
            );

        const lines = ["📋 *MENU DE COMANDOS*", ""];

        for (const section of sections) {
            lines.push(`*${section.category.title}*`);
            for (const command of section.commands) {
                lines.push(
                    `*${prefix}${command.usage ?? command.name}* — ${command.description}`,
                );
            }
            lines.push("");
        }

        if (!matchedCategory) {
            lines.push(
                "━━━━━━━━━━━━━━━━━━━━",
                `ℹ️ Use *${prefix}menu <categoria>* para ver uma categoria: figurinhas, brincadeiras, jogos, ia, utilidades, admin.`,
                `ℹ️ Use *${prefix}menu info* para informações sobre o bot.`,
            );
        }

        await reply(lines.join("\n"));
    },
};
