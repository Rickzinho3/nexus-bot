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
import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

export interface SendButtonsMessageOptions {
    text: string;
    footer?: string;
    title?: string;
    buttons: InteractiveButton[];
    quoted?: WAMessage;
    ai?: boolean;
}

export async function sendButtonsMessage(
    sock: WASocket,
    jid: string,
    { text, footer, title, buttons, quoted, ai }: SendButtonsMessageOptions,
): Promise<unknown> {
    return sendInteractive(sock, jid, {
        text,
        footer,
        title,
        buttons,
        quoted,
        ai,
    });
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
