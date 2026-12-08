import {
    jidNormalizedUser,
    type GroupMetadata,
    type WAMessage,
    type WASocket,
} from "@whiskeysockets/baileys";

// O WhatsApp pode identificar o remetente pelo LID (ex.: "123456789012345@lid")
// em vez do número de telefone. Quando isso acontece, o Baileys coloca o JID
// com o número em message.key.participantAlt (grupo) ou remoteJidAlt (DM).
// Por isso o remetente é resolvido como uma lista de candidatos: o número
// vale mesmo quando o LID chega primeiro.
export function getSenderJids(message: WAMessage, sock: WASocket): string[] {
    const key = message.key;
    const raw: (string | undefined | null)[] = [];
    if (key.fromMe) {
        raw.push(sock.user?.id);
    } else if (key.participant) {
        // Grupo: participant pode ser o LID; participantAlt traz o número.
        raw.push(key.participantAlt, key.participant);
    } else {
        // DM: não há participant; o remetente é o próprio chat.
        raw.push(key.remoteJidAlt, key.remoteJid);
    }
    const seen = new Set<string>();
    const out: string[] = [];
    for (const jid of raw) {
        const normalized = jidNormalizedUser(jid ?? "");
        if (normalized && !seen.has(normalized)) {
            seen.add(normalized);
            out.push(normalized);
        }
    }
    return out;
}

// Primeiro candidato (prefere o número de telefone ao LID).
export function getSenderJid(message: WAMessage, sock: WASocket): string {
    return getSenderJids(message, sock)[0] ?? "";
}

// Só admin ("admin") ou criador ("superadmin") do grupo pode executar os
// comandos de admin. Não existe mais validação de dono do bot.
export function isGroupAdmin(
    message: WAMessage,
    sock: WASocket,
    participants: GroupMetadata["participants"],
): boolean {
    if (message.key.fromMe) return true;
    const senders = getSenderJids(message, sock);
    const me = participants.find((p) =>
        [p.id, p.lid, (p as { phoneNumber?: string }).phoneNumber].some(
            (i) => i && senders.includes(jidNormalizedUser(i)),
        ),
    );
    return !!me?.admin;
}
