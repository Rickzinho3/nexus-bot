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

export function getSenderJid(message: WAMessage, sock: WASocket): string {
    if (message.key.fromMe) return jidNormalizedUser(sock.user?.id ?? "");
    return jidNormalizedUser(message.key.participant ?? "");
}

// Sem fallback: só ADMIN_NUMBER(S) vale como dono.
export function isOwner(message: WAMessage, sock: WASocket): boolean {
    const sender = getSenderJid(message, sock);
    if (!sender) return false;
    return getOwnerJids().includes(sender);
}

export function isGroupAdmin(
    message: WAMessage,
    sock: WASocket,
    participants: GroupMetadata["participants"],
): boolean {
    if (isOwner(message, sock)) return true;
    if (message.key.fromMe) return true;
    const sender = getSenderJid(message, sock);
    const me = participants.find((p) =>
        [p.id, p.lid].some((i) => i && jidNormalizedUser(i) === sender),
    );
    return !!me?.admin;
}
