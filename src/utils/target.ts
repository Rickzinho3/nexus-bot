import { jidNormalizedUser, type WAMessage } from "@whiskeysockets/baileys";

/**
 * Membro-alvo de um comando: o primeiro mencionado ou, sem menção, o autor da
 * mensagem respondida. Devolve o JID normalizado.
 */
export function getTargetJid(message: WAMessage): string | null {
    const info = message.message?.extendedTextMessage?.contextInfo;
    const target = info?.mentionedJid?.[0] ?? info?.participant;
    return target ? jidNormalizedUser(target) : null;
}
