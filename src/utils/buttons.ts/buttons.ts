/**
 * Botões interativos do WhatsApp (pacote `baileys-buttons`).
 *
 * Como usar em qualquer comando:
 *
 *   import { sendButtonsMessage, urlButton } from "../../utils/buttons.js";
 *
 *   await sendButtonsMessage(sock, jid, {
 *     text: "🌐 *Nosso site*\n\nhttps://bot-orbit.space/",
 *     buttons: [urlButton("Abrir site 🌐", "https://bot-orbit.space/")],
 *     quoted: message,
 *   });
 *
 * Para mencionar alguém no texto (o WhatsApp mostrar o nome em vez de
 * "@numero"), passe `mentions` com os JIDs mencionados:
 *
 *   await sendButtonsMessage(sock, jid, {
 *     text: `Parou em @${chosenJid.split("@")[0]}!`,
 *     buttons: [quickReplyButton("id", "Texto")],
 *     mentions: [chosenJid],
 *     quoted: message,
 *   });
 *
 * Tipos de botão:
 * - `urlButton(texto, url)` — abre um link ao tocar. Funciona sozinho.
 * - `copyButton(texto, codigo)` — copia o código para a área de
 *   transferência ao tocar. Funciona sozinho.
 * - `callButton(texto, telefone)` — disca o número ao tocar. Funciona sozinho.
 * - `quickReplyButton(id, texto)` — botão de resposta rápida: o toque devolve
 *   o `id` ao bot. Ele só faz sentido com um handler de toques no bot que leia
 *   esse `id` e responda de acordo. Esse handler NÃO faz parte desta função.
 */

import {
    ctaCall,
    ctaCopy,
    ctaUrl,
    quickReply,
    sendInteractive,
    type InteractiveButton,
} from "baileys-buttons";
import {
    generateWAMessageFromContent,
    proto,
    type WAMessage,
    type WASocket,
} from "@whiskeysockets/baileys";

export interface SendButtonsMessageOptions {
    text: string;
    footer?: string;
    title?: string;
    buttons: InteractiveButton[];
    quoted?: WAMessage;
    ai?: boolean;
    /**
     * JIDs mencionados no texto. Sem isso, o WhatsApp mostra "@numero"
     * em vez do nome da pessoa. O pacote baileys-buttons não repassa
     * menções, então com `mentions` a mensagem é montada aqui, do mesmo
     * jeito que o pacote monta (viewOnceMessage + nós binários), só
     * acrescentando o contextInfo.mentionedJid.
     */
    mentions?: string[];
}

export async function sendButtonsMessage(
    sock: WASocket,
    jid: string,
    options: SendButtonsMessageOptions,
): Promise<unknown> {
    const { text, footer, title, buttons, quoted, ai, mentions } = options;

    if (!mentions || mentions.length === 0) {
        return sendInteractive(sock, jid, {
            text,
            footer,
            title,
            buttons,
            quoted,
            ai,
        });
    }

    const userJid = sock.user?.id;
    if (!userJid) {
        throw new Error("sendButtonsMessage: bot sem usuário conectado.");
    }

    const msg = generateWAMessageFromContent(
        jid,
        {
            viewOnceMessage: {
                message: {
                    messageContextInfo: {
                        deviceListMetadata: {},
                        deviceListMetadataVersion: 2,
                    },
                    interactiveMessage:
                        proto.Message.InteractiveMessage.create({
                            header:
                                proto.Message.InteractiveMessage.Header.create(
                                    {
                                        title: title ?? "",
                                        hasMediaAttachment: false,
                                    },
                                ),
                            body: proto.Message.InteractiveMessage.Body.create(
                                { text },
                            ),
                            footer:
                                proto.Message.InteractiveMessage.Footer.create(
                                    { text: footer ?? "" },
                                ),
                            contextInfo: { mentionedJid: mentions },
                            nativeFlowMessage:
                                proto.Message.InteractiveMessage.NativeFlowMessage.create(
                                    { buttons },
                                ),
                        }),
                },
            },
        },
        { quoted, userJid },
    );

    if (!msg.message) {
        throw new Error("sendButtonsMessage: mensagem gerada sem conteúdo.");
    }

    // Nós binários que o WhatsApp exige em volta da mensagem interativa
    // (os mesmos que o baileys-buttons manda). Em conversa privada, o nó
    // `bot` faz aparecer o selo de IA; `ai: false` omite esse nó.
    const additionalNodes: NonNullable<
        Parameters<WASocket["relayMessage"]>[2]["additionalNodes"]
    > = [
        {
            tag: "biz",
            attrs: {},
            content: [
                {
                    tag: "interactive",
                    attrs: { type: "native_flow", v: "1" },
                    content: [
                        {
                            tag: "native_flow",
                            attrs: { v: "9", name: "mixed" },
                        },
                    ],
                },
            ],
        },
    ];
    if (ai !== false && !jid.endsWith("@g.us")) {
        additionalNodes.push({ tag: "bot", attrs: { biz_bot: "1" } });
    }

    await sock.relayMessage(jid, msg.message, {
        ...(msg.key.id ? { messageId: msg.key.id } : {}),
        additionalNodes,
    });
    return msg.key;
}

export function urlButton(displayText: string, url: string): InteractiveButton {
    return ctaUrl(displayText, url);
}

export function copyButton(displayText: string, copyCode: string): InteractiveButton {
    return ctaCopy(displayText, copyCode);
}

export function callButton(displayText: string, phoneNumber: string): InteractiveButton {
    return ctaCall(displayText, phoneNumber);
}

export function quickReplyButton(id: string, displayText: string): InteractiveButton {
    return quickReply(id, displayText);
}
