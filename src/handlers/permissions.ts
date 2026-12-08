import {
    jidNormalizedUser,
    type GroupMetadata,
    type WAMessage,
    type WASocket,
} from "@whiskeysockets/baileys";


// "5511999999999" -> "5511999999999@s.whatsapp.net"
export function normalizeNumber(raw: string): string {
    const digits = raw.replace(/\D/g, "");
    return digits ? `${digits}@s.whatsapp.net` : "";
}


// Lê ADMIN_NUMBERS (lista) ou ADMIN_NUMBER (único) do .env
export function getOwnerJids(): string[] {
    const raw = process.env.ADMIN_NUMBERS ?? process.env.ADMIN_NUMBER ?? "";
    return raw
        .split(",")
        .map((n) => normalizeNumber(n))
        .filter(Boolean);
}


// O WhatsApp pode identificar o remetente pelo LID (ex.: "123456789012345@lid")
// em vez do número de telefone. Quando isso acontece, o Baileys coloca o JID
// com o número em message.key.participantAlt (grupo) ou remoteJidAlt (DM).
// Por isso o remetente é resolvido como uma lista de candidatos: o número
// vale como dono/admin mesmo quando o LID chega primeiro.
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

// Sem fallback: só ADMIN_NUMBER(S) vale como dono.
export function isOwner(message: WAMessage, sock: WASocket): boolean {
    const owners = getOwnerJids();
    if (owners.length === 0) return false;
    return getSenderJids(message, sock).some((sender) =>
        owners.includes(sender),
    );
}

export function isGroupAdmin(
    message: WAMessage,
    sock: WASocket,
    participants: GroupMetadata["participants"],
): boolean {
    if (isOwner(message, sock)) return true;
    if (message.key.fromMe) return true;
    const senders = getSenderJids(message, sock);
    const me = participants.find((p) =>
        [p.id, p.lid, (p as { phoneNumber?: string }).phoneNumber].some(
            (i) => i && senders.includes(jidNormalizedUser(i)),
        ),
    );
    return !!me?.admin;
}
