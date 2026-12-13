import type {
    GroupMetadata,
    WASocket,
    WAMessage,
} from "@whiskeysockets/baileys";

import { getSenderJid, getSenderJids, isGroupAdmin } from "./permissions.js";
import { getCommand } from "../commands/index.js";
import { logActivityEvent } from "../database/activity.js";
import { isDashboardGroupActive } from "../database/groups.js";
import { getCommandPrefix } from "../database/settings.js";
import { registerGroupMessage } from "../database/ranking.js";
import { getGroupSettings } from "../database/group-settings.js";
import { isAnyMuted } from "../database/muted-members.js";

import { handleAntiLink, handleAntiSpam } from "./moderation.js";
import { handleAutomation } from "./automations.js";

import { handleFlagResponse, startFlagGame } from "../games/flag.js";
import { handleQuizResponse, startQuizGame } from "../games/quiz.js";
import { handleMatematicaResponse, startMatematicaGame } from "../games/matematica.js";
import { handleForcaMessage, startForcaGame } from "../games/forca.js";
import { handleVodResponse } from "../fun/vod.js";
import {
    handleVelhaMessage,
    handleVelhaPlayAgain,
} from "../games/velha.js";
// import { getButtonReplyId } from "baileys-buttons";

function getButtonResponseId(message: WAMessage["message"]): string | null {
    if (!message) return null;

    // Botões quickReply (Native Flow)
    const paramsJson =
        message.interactiveResponseMessage
            ?.nativeFlowResponseMessage?.paramsJson;

    if (paramsJson) {
        try {
            const params = JSON.parse(paramsJson) as { id?: unknown };

            if (typeof params.id === "string") {
                return params.id;
            }
        } catch {
            console.error("[BUTTONS] Erro ao interpretar resposta interativa.");
        }
    }

    // Formatos antigos do Baileys
    return (
        message.buttonsResponseMessage?.selectedButtonId ??
        message.templateButtonReplyMessage?.selectedId ??
        message.listResponseMessage?.singleSelectReply?.selectedRowId ??
        null
    );
}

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

        // Permitir a um admin do grupo reativar/gerenciar o grupo pelo comando group.
        let pausedGroupAdmin = false;
        if (commandName?.toLowerCase() === "group") {
            try {
                const meta = await sock.groupMetadata(jid);
                pausedGroupAdmin = isGroupAdmin(message, sock, meta.participants);
            } catch {
                pausedGroupAdmin = false;
            }
        }
        if (pausedGroupAdmin) {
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

    // RESPOSTAS DO JOGO DA BANDEIRA
    const buttonId = getButtonResponseId(message.message);

    if (buttonId?.startsWith("flag:")) {
        console.log("[FLAG] Identidade do participante:", {
            participant: message.key.participant,
            participantAlt: message.key.participantAlt,
            senderResolved: getSenderJid(message, sock),
        });

        await handleFlagResponse(
            sock,
            userId,
            message,
            jid,
            message.key.participant ?? getSenderJid(message, sock),
            buttonId,
            participantName,
        );

        return;
    }

    // RESPOSTAS DO JOGO DO QUIZ
    if (buttonId?.startsWith("quiz:")) {
        console.log("[QUIZ] Identidade do participante:", {
            participant: message.key.participant,
            participantAlt: message.key.participantAlt,
            senderResolved: getSenderJid(message, sock),
        });

        await handleQuizResponse(
            sock,
            userId,
            message,
            jid,
            message.key.participant ?? getSenderJid(message, sock),
            buttonId,
            participantName,
        );

        return;
    }

    // RESPOSTAS DO VERDADE OU DESAFIO (/vod)
    if (buttonId?.startsWith("vod:")) {
        await handleVodResponse(
            sock,
            userId,
            message,
            jid,
            [
                message.key.participant,
                message.key.participantAlt,
                ...getSenderJids(message, sock),
            ].filter((participant): participant is string => !!participant),
            buttonId,
        );

        return;
    }

    // BOTÃO JOGAR NOVAMENTE DO JOGO DA VELHA (mesmos dois jogadores)
    if (buttonId?.startsWith("velha:")) {
        await handleVelhaPlayAgain(
            sock,
            userId,
            message,
            jid,
            [
                message.key.participant,
                message.key.participantAlt,
                ...getSenderJids(message, sock),
            ].filter((participant): participant is string => !!participant),
            buttonId,
        );

        return;
    }

    // Inicia uma nova partida a partir do botão
    if(buttonId?.includes("quiz_game")) {
        startQuizGame(sock, userId, jid, message)
    }

    if(buttonId?.includes("forca_game")) {
        startForcaGame(sock, userId, jid, message)
    }

    if(buttonId?.includes("flag_game")) {
        startFlagGame(sock, userId, jid, message)
    }

    if(buttonId?.includes("mtm_facil")) {
        startMatematicaGame(sock, userId, jid, message, 'facil')
    }

    if(buttonId?.includes("mtm_medio")) {
        startMatematicaGame(sock, userId, jid, message, 'medio')
    }

    if(buttonId?.includes("mtm_dificil")) {
        startMatematicaGame(sock, userId, jid, message, 'dificil')
    }

    // RESPOSTAS DO JOGO DE MATEMÁTICA
    if (buttonId?.startsWith("matematica:")) {
        console.log("[MATEMATICA] Identidade do participante:", {
            participant: message.key.participant,
            participantAlt: message.key.participantAlt,
            senderResolved: getSenderJid(message, sock),
        });

        await handleMatematicaResponse(
            sock,
            userId,
            message,
            jid,
            message.key.participant ?? getSenderJid(message, sock),
            buttonId,
            participantName,
        );

        return;
    }

    // MEMBROS SILENCIADOS (/mute): apagar tudo que enviarem
    if (!message.key.fromMe) {
        try {
            if (await isAnyMuted(userId, jid, getSenderJids(message, sock))) {
                await sock.sendMessage(jid, { delete: message.key });
                return;
            }
        } catch (error) {
            console.error("[MUTE] Erro ao apagar mensagem de silenciado:", error);
        }
    }

    // ANTI-SPAM
    const wasSpam = await handleAntiSpam(
        sock,
        userId,
        jid,
        message,
        text,
    );

    if (wasSpam) return;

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

    // IGNORAR MENSAGENS SEM PREFIXO
    if (!text.startsWith(prefix)) {
        // CHUTES DO JOGO DA FORCA: só com partida ativa no grupo, uma
        // letra só ou a palavra-alvo viram chute; o resto é conversa
        // normal. A captura entra depois da moderação (mute,
        // anti-spam e anti-link) e da contagem no ranking, e só para
        // mensagens sem prefixo de comando e que não são do bot.
        // JOGADA DO JOGO DA VELHA: número da casa (1-9) de quem está
        // na vez. Vale também fromMe quando o dono do número do bot é
        // um dos jogadores; as mensagens do próprio bot nunca são só
        // um número, então não viram jogada.
        // AUTOMAÇÕES por palavra-chave (depois da moderação, antes dos
        // jogos): uma regra casando responde e encerra o processamento.
        const handledAutomation = await handleAutomation(
            sock,
            userId,
            jid,
            message,
            text,
            participantName,
        );
        if (handledAutomation) {
            await recordMessageProcessed(
                userId,
                jid,
                participantName,
                "Automação por palavra-chave respondida",
            );
            return;
        }

        const handledVelha = await handleVelhaMessage(
            sock,
            userId,
            message,
            jid,
            [
                message.key.participant,
                message.key.participantAlt,
                ...getSenderJids(message, sock),
            ].filter((participant): participant is string => !!participant),
            text,
            participantName,
        );

        if (!handledVelha && !message.key.fromMe) {
            await handleForcaMessage(
                sock,
                userId,
                message,
                jid,
                message.key.participant ?? getSenderJid(message, sock),
                text,
                participantName,
            );
        }

        await recordMessageProcessed(
            userId,
            jid,
            participantName,
            "Mensagem processada no grupo",
        );

        return;
    }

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

        return;
    }

    const command = getCommand(commandName.toLowerCase());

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

    // VERIFICAR PERMISSÕES
    const senderJid = getSenderJid(message, sock);
    let groupMeta: GroupMetadata | undefined;
    let groupAdmin = false;
    if (command.permission === "admin") {
        try {
            groupMeta = await sock.groupMetadata(jid);
            groupAdmin = isGroupAdmin(message, sock, groupMeta.participants);
        } catch {
            groupMeta = undefined;
            groupAdmin = false;
        }
    }
    const negar = async () => {
        console.log(`[permissão] Negado: ${command.name} para ${senderJid}`);
        await sock.sendMessage(jid,
            { text: "Você não tem permissão para executar este comando." },
            { quoted: message });
    };
    if (command.permission === "admin" && !groupAdmin) {
        await negar();
        return;
    }

    // EXECUTAR COMANDO
    try {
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
            senderJid, isGroupAdmin: groupAdmin, groupMeta,
        });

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
