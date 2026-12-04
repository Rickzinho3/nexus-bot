
import type {
    WASocket,
    WAMessage,
} from "@whiskeysockets/baileys";

import { isOwner } from "./permissions.js";
import { getCommand } from "../commands/index.js";
import { logActivityEvent } from "../database/activity.js";
import { isDashboardGroupActive } from "../database/groups.js";
import { getCommandPrefix } from "../database/settings.js";
import { registerGroupMessage } from "../database/ranking.js";
import { getGroupSettings } from "../database/group-settings.js";

import { handleAntiLink } from "./moderation.js";

async function recordMessageProcessed(
    userId: string,
    groupJid: string,
    participantName: string | null,
    description: string,
): Promise<void> {
    try {
        await logActivityEvent({
            userId,
            groupJid,
            eventType: "message_processed",
            participantName,
            description,
        });
    } catch (error) {
        console.error("[ACTIVITY] Erro ao registrar mensagem:", error);
    }
}

async function recordRankingMessage(
    userId: string,
    groupJid: string,
    participantJid: string,
    participantName: string | null,
): Promise<void> {
    try {
        await registerGroupMessage(
            userId,
            groupJid,
            participantJid,
            participantName,
        );
    } catch (error) {
        console.error("[RANKING] Erro ao registrar mensagem:", error);
    }
}

export async function handleMessages(
    sock: WASocket,
    userId: string,
    message: WAMessage,
): Promise<void> {
    if (!userId?.trim()) {
        console.error("[MESSAGES] userId inválido.");
        return;
    }

    const jid = message.key.remoteJid;

    if (!jid || !jid.endsWith("@g.us")) return;

    const content = message.message;
    if (!content) return;

    // Não ignorar mensagens fromMe: o dono usa o próprio número do bot.

    const text =
        content.conversation ??
        content.extendedTextMessage?.text ??
        content.imageMessage?.caption ??
        content.videoMessage?.caption ??
        "";

    const prefix = await getCommandPrefix(userId);
    const participantName = message.pushName?.trim() || null;

    let groupIsActive = false;
    let groupIsManaged = false;

    try {
        groupIsActive = await isDashboardGroupActive(userId, jid);

        if (groupIsActive) {
            const settings = await getGroupSettings(userId, jid);
            groupIsManaged = settings?.managed ?? true;
        }

        console.log("[DEBUG] Grupo ativo:", groupIsActive);
        console.log("[DEBUG] Gestão ativada:", groupIsManaged);
    } catch (error) {
        console.error(
            "[GROUPS] Erro ao verificar configurações do grupo:",
            error,
        );

        return;
    }

    // Bloquear toda a gestão quando o grupo estiver pausado.
    if (!groupIsManaged) {
        const [commandName] = text.startsWith(prefix)
            ? text.slice(prefix.length).trim().split(/\s+/)
            : [];

        // Permitir ao dono reativar/gerenciar o grupo pelo comando group.
        if (
            commandName?.toLowerCase() === "group" &&
            isOwner(message)
        ) {
            const command = getCommand("group");

            if (command) {
                await command.execute({
                    sock,
                    userId,
                    jid,
                    args: text.slice(prefix.length).trim().split(/\s+/).slice(1),
                    message,
                    reply: async (replyText, mentions = []) => {
                        await sock.sendMessage(
                            jid,
                            {
                                text: replyText,
                                ...(mentions.length > 0 ? { mentions } : {}),
                            },
                            { quoted: message },
                        );
                    },
                });
            }
        }

        return;
    }

    // ANTI-LINK
    const wasModerated = await handleAntiLink(
        sock,
        userId,
        jid,
        message,
        text,
    );

    if (wasModerated) return;

    // REGISTRAR MENSAGEM NO RANKING
    if (message.key.participant) {
        await recordRankingMessage(
            userId,
            jid,
            message.key.participant,
            participantName,
        );
    }

    console.log("[DEBUG] Texto recebido:", JSON.stringify(text));
    console.log("[DEBUG] Prefixo configurado:", JSON.stringify(prefix));

    // IGNORAR MENSAGENS SEM PREFIXO
    if (!text.startsWith(prefix)) {
        await recordMessageProcessed(
            userId,
            jid,
            participantName,
            "Mensagem processada no grupo",
        );

        console.log("[DEBUG] Ignorado: prefixo não encontrado.");
        return;
    }

    console.log("[DEBUG] Prefixo reconhecido!");

    // IDENTIFICAR COMANDO E ARGUMENTOS
    const [commandName, ...args] = text
        .slice(prefix.length)
        .trim()
        .split(/\s+/);

    if (!commandName) {
        await recordMessageProcessed(
            userId,
            jid,
            participantName,
            "Mensagem processada no grupo",
        );

        console.log("[DEBUG] Nome do comando vazio.");
        return;
    }

    console.log("[DEBUG] Comando procurado:", commandName);

    const command = getCommand(commandName.toLowerCase());

    console.log("[DEBUG] Comando encontrado:", !!command);

    if (!command) {
        await recordMessageProcessed(
            userId,
            jid,
            participantName,
            "Mensagem processada no grupo",
        );

        return;
    }

    await recordMessageProcessed(
        userId,
        jid,
        participantName,
        `Comando ${prefix}${command.name} processado`,
    );

    console.log(`[COMMAND] ${command.name} | Grupo: ${jid}`);

    // VERIFICAR PERMISSÕES
    if (
        command.permission === "owner" &&
        !isOwner(message)
    ) {
        console.log("[DEBUG] Comando bloqueado: usuário não é owner.");

        await sock.sendMessage(
            jid,
            {
                text: "❌ Você não tem permissão para executar este comando.",
            },
            { quoted: message },
        );

        return;
    }

    // EXECUTAR COMANDO
    try {
        console.log("[DEBUG] Executando comando:", command.name);

        await command.execute({
            sock,
            userId,
            jid,
            args,
            message,
            reply: async (replyText, mentions = []) => {
                await sock.sendMessage(
                    jid,
                    {
                        text: replyText,
                        ...(mentions.length > 0 ? { mentions } : {}),
                    },
                    { quoted: message },
                );
            },
        });

        console.log("[DEBUG] Comando executado com sucesso.");
    } catch (error) {
        console.error(
            `[COMMANDS] Erro ao executar ${commandName}:`,
            error,
        );

        await sock.sendMessage(
            jid,
            {
                text: "❌ Ocorreu um erro ao executar esse comando.",
            },
            { quoted: message },
        );
    }
}
