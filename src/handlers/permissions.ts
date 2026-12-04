import type { WAMessage } from "@whiskeysockets/baileys";

export function isOwner(message: WAMessage): boolean {
    return message.key.fromMe === true;
}
