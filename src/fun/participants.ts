import { jidNormalizedUser, type WASocket, type WAMessage } from "@whiskeysockets/baileys";
import { getSenderJids } from "../handlers/permissions.js";

/** JIDs mencionados na mensagem, normalizados e sem repetição. */
export function getMentionedJids(message: WAMessage): string[] {
    const mentioned =
        message.message?.extendedTextMessage?.contextInfo?.mentionedJid ?? [];

    return [...new Set(mentioned.map((jid) => jidNormalizedUser(jid)))];
}

/**
 * Identidades de quem mandou o comando (número primeiro, LID depois),
 * para conferir com menções e registros que podem vir em outro formato.
 */
export function getSenderCandidates(
    message: WAMessage,
    sock: WASocket,
): string[] {
    return getSenderJids(message, sock);
}

/** Identidades do próprio bot (número e LID, quando conhecidos). */
export function getBotJids(sock: WASocket): string[] {
    const raw = [
        sock.user?.id,
        (sock.user as { lid?: string } | undefined)?.lid,
    ];

    return [
        ...new Set(
            raw
                .filter((jid): jid is string => !!jid)
                .map((jid) => jidNormalizedUser(jid)),
        ),
    ];
}
