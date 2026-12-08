import type { WAMessage } from "@whiskeysockets/baileys";

export function isOwner(message: WAMessage, userId: string): boolean {
    return userId == process.env.OWNER;
}
