import makeWASocket, {
    DisconnectReason,
    fetchLatestBaileysVersion,
    jidNormalizedUser,
    type WASocket,
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import pino from "pino";
import qrcode from "qrcode-terminal";
import QRCode from "qrcode";
import "dotenv/config";
import { handleMessages } from "../handlers/messages.js";
import { handleWelcome } from "../handlers/welcome.js";
import { handleGoodbye } from "../handlers/goodbye.js";
import { updateBotStatus } from "../database/status.js";
import { syncWhatsAppGroups } from "../database/groups.js";
import {
    getOrCreateWhatsAppSession,
    updateWhatsAppSessionStatus,
    updateWhatsAppPhoneNumber,
    deleteWhatsAppAuthState,
} from "../database/whatsapp-sessions.js";
import { useNeonAuthState } from "./neon-auth-state.js";
import {
    noteWhatsAppFinalDisconnect,
    noteWhatsAppOpen,
    noteWhatsAppTransientClose,
} from "../notifications/push.js";

// CONFIGURAÇÃO DO LOGGER
export const logger = pino({ level: "silent" });

export type SessionRuntime = {
    userId: string;
    sock?: WASocket;
    connecting: boolean;
    manualDisconnect: boolean;
    /** Instante (ms) em que a conexão atual do WhatsApp foi estabelecida. */
    connectedAt?: number;
    currentQr?: string;
    qrGeneratedAt?: number;
    profilePicture?: { picture: ProfilePicture | null; fetchedAt: number };
    profilePictureLoading?: Promise<ProfilePicture | null>;
    reconnectAttempts?: number;
    onDisconnect?: () => void;
    method?: ConnectionMethod;
    pairingPhone?: string;
    pairingCode?: string;
    pairingExpiresAt?: number;
    qrImage?: string;
};

const sessions = new Map<string, SessionRuntime>();
const DEFAULT_TIMEOUT_MS = 120_000;
const SESSION_TIMEOUT_MS = 60_000;
const AUTH_DIR = process.env.WHATSAPP_AUTH_DIR ?? "/data/whatsapp-sessions";
const RECONNECT_BASE_DELAY = 1000;
const MAX_RECONNECT_ATTEMPTS = 10;

export interface ProfilePicture {
    contentType: string;
    data: string;
}

export type ConnectionMethod = "qr" | "code";

export interface ConnectOptions {
    method?: ConnectionMethod;
    phoneNumber?: string;
}

const PAIRING_CODE_TTL_MS = 120_000;
const PROFILE_PICTURE_TTL_MS = 60_000;
const PROFILE_PICTURE_TIMEOUT_MS = 30_000;
/** Tamanho máximo aceito para a foto de perfil (300 KB). */
const PROFILE_PICTURE_MAX_BYTES = 300 * 1024;
/** Tipos de imagem aceitos para a foto de perfil. */
const PROFILE_PICTURE_CONTENT_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
]);

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// LIMPA O QR APÓS EXPIRAR
export function getSessionRuntime(userId: string): SessionRuntime {
    let runtime = sessions.get(userId);
    if (!runtime) {
        runtime = {
            userId,
            connecting: false,
            manualDisconnect: false,
        };
        sessions.set(userId, runtime);
    }
    return runtime;
}

export function getWhatsAppSocket(userId: string): WASocket | undefined {
    return sessions.get(userId)?.sock;
}

/** Usuários com conexão do WhatsApp aberta agora (para o heartbeat). */
export function getConnectedUserIds(): string[] {
    return [...sessions.values()]
        .filter((runtime) => runtime.connectedAt)
        .map((runtime) => runtime.userId);
}

export function getWhatsAppQr(userId: string): string | undefined {
    const runtime = sessions.get(userId);
    if (
        !runtime?.currentQr ||
        !runtime.qrGeneratedAt ||
        Date.now() - runtime.qrGeneratedAt > SESSION_TIMEOUT_MS
    ) {
        return undefined;
    }
    return runtime.currentQr;
}

export async function getWhatsAppQrCode(
    userId: string,
): Promise<string | undefined> {
    const qr = getWhatsAppQr(userId);
    if (!qr) {
        return undefined;
    }
    return QRCode.toDataURL(qr);
}

export function getWhatsAppPhoneNumber(userId: string): string | undefined {
    const sock = sessions.get(userId)?.sock;
    const userIdFromSocket = sock?.user?.id;
    if (!userIdFromSocket) {
        return undefined;
    }
    return jidNormalizedUser(userIdFromSocket).split("@")[0];
}

export function toInternationalPhone(
    value: string | null | undefined,
): string | null {
    if (!value || value.includes("@lid")) {
        return null;
    }
    const raw = value.split("@")[0]?.split(":")[0] ?? "";
    const digits = raw.replace(/\D/g, "");
    if (!/^[1-9]\d{7,14}$/.test(digits)) {
        return null;
    }
    return `+${digits}`;
}

// INSTANTE DA CONEXÃO
/**
 * Instante (ms) em que a conexão atual do WhatsApp foi estabelecida,
 * ou null quando não há conexão ativa. Usado pelos comandos de ping
 * e de informações para calcular há quanto tempo o bot está on-line.
 */
export function getWhatsAppConnectedAt(userId: string): number | null {
    return sessions.get(userId)?.connectedAt ?? null;
}

// QR, CÓDIGO DE PAREAMENTO E PERFIL
export function getWhatsAppQR(userId: string): string | null {
    return sessions.get(userId)?.qrImage ?? null;
}

export function getWhatsAppQRValue(userId: string): string | null {
    return sessions.get(userId)?.currentQr ?? null;
}

export function getWhatsAppProfileName(userId: string): string | null {
    const name = sessions.get(userId)?.sock?.user?.name?.trim();
    return name ? name.slice(0, 100) : null;
}

export function getWhatsAppConnectionMethod(
    userId: string,
): ConnectionMethod {
    return sessions.get(userId)?.method ?? "qr";
}

export function getWhatsAppPairingCode(
    userId: string,
): { code: string; expiresAt: string } | null {
    const runtime = sessions.get(userId);
    if (!runtime?.pairingCode || !runtime.pairingExpiresAt) {
        return null;
    }
    if (Date.now() > runtime.pairingExpiresAt) {
        clearPairing(userId);
        return null;
    }
    return {
        code: runtime.pairingCode,
        expiresAt: new Date(runtime.pairingExpiresAt).toISOString(),
    };
}

function clearPairing(userId: string): void {
    const runtime = sessions.get(userId);
    if (!runtime) {
        return;
    }
    runtime.pairingCode = undefined;
    runtime.pairingExpiresAt = undefined;
}

export function formatPairingCode(code: string): string {
    return code.replace(/(.{4})(?=.)/g, "$1-");
}

async function issuePairingCode(
    userId: string,
    sock: WASocket,
): Promise<void> {
    const runtime = getSessionRuntime(userId);
    const phone = runtime.pairingPhone;
    if (!phone) {
        return;
    }
    const code = await sock.requestPairingCode(phone.replace(/\D/g, ""));
    runtime.pairingCode = formatPairingCode(code);
    runtime.pairingExpiresAt = Date.now() + PAIRING_CODE_TTL_MS;
    await updateWhatsAppSessionStatus(userId, "waiting_qr");
}

async function downloadProfilePicture(
    userId: string,
    sock: WASocket,
): Promise<ProfilePicture | null> {
    const phoneNumber = getWhatsAppPhoneNumber(userId);
    if (!phoneNumber) {
        return null;
    }
    try {
        const url = await sock.profilePictureUrl(
            `${phoneNumber}@s.whatsapp.net`,
            "image",
            PROFILE_PICTURE_TIMEOUT_MS,
        );
        if (!url) {
            return null;
        }
        const response = await fetch(url, {
            signal: AbortSignal.timeout(PROFILE_PICTURE_TIMEOUT_MS),
        });
        if (!response.ok) {
            return null;
        }
        const contentLength = Number(response.headers.get("content-length"));
        if (
            Number.isFinite(contentLength) &&
            contentLength > PROFILE_PICTURE_MAX_BYTES
        ) {
            return null;
        }
        const contentType = response.headers
            .get("content-type")
            ?.split(";")[0]
            ?.trim()
            .toLowerCase();
        if (!contentType || !PROFILE_PICTURE_CONTENT_TYPES.has(contentType)) {
            return null;
        }
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length === 0 || buffer.length > PROFILE_PICTURE_MAX_BYTES) {
            return null;
        }
        return { contentType, data: buffer.toString("base64") };
    } catch {
        return null;
    }
}

async function loadProfilePicture(
    userId: string,
): Promise<ProfilePicture | null> {
    const runtime = getSessionRuntime(userId);
    const cached = runtime.profilePicture;
    if (
        cached &&
        Date.now() - cached.fetchedAt < PROFILE_PICTURE_TTL_MS
    ) {
        return cached.picture;
    }
    if (runtime.profilePictureLoading) {
        return runtime.profilePictureLoading;
    }
    const sock = runtime.sock;
    if (!sock) {
        return null;
    }
    const loading = (async () => {
        const picture = await downloadProfilePicture(userId, sock);
        runtime.profilePicture = { picture, fetchedAt: Date.now() };
        runtime.profilePictureLoading = undefined;
        return picture;
    })();
    runtime.profilePictureLoading = loading;
    return loading;
}

export async function getWhatsAppProfilePicture(
    userId: string,
): Promise<ProfilePicture | null> {
    return loadProfilePicture(userId);
}

// SINCRONIZAÇÃO DE GRUPOS
/**
 * Busca os grupos em que o bot participa e sincroniza com o banco,
 * com até 3 tentativas em caso de falha transitória.
 */
async function syncGroupsWithRetry(
    userId: string,
    sock: WASocket,
): Promise<void> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const groups = await sock.groupFetchAllParticipating();
            await syncWhatsAppGroups(userId, Object.values(groups));
            return;
        } catch (error) {
            lastError = error;
            logger.warn(
                { error, userId, attempt },
                "Falha ao sincronizar grupos do WhatsApp",
            );
            if (attempt < 3) {
                await delay(1000);
            }
        }
    }
    throw lastError;
}

// DESCONECTAR SESSÃO
export async function stopWhatsApp(userId: string): Promise<void> {
    const runtime = sessions.get(userId);
    if (!runtime) {
        return;
    }
    runtime.manualDisconnect = true;
    runtime.onDisconnect = undefined;
    const sock = runtime.sock;
    const wasConnected = Boolean(runtime.connectedAt);
    runtime.sock = undefined;
    runtime.connectedAt = undefined;
    runtime.currentQr = undefined;
    runtime.qrGeneratedAt = undefined;
    runtime.qrImage = undefined;
    runtime.reconnectAttempts = 0;
    clearPairing(userId);
    try {
        if (sock) {
            sock.ev.removeAllListeners("connection.update");
            await sock.logout();
        }
    } catch (error) {
        logger.warn({ error, userId }, "Erro ao desconectar sessão");
    }
    try {
        await updateWhatsAppSessionStatus(userId, "disconnected");
    } catch (error) {
        logger.warn({ error, userId }, "Erro ao atualizar status da sessão");
    }
    try {
        await updateBotStatus(userId, "offline");
    } catch (error) {
        logger.warn({ error, userId }, "Erro ao atualizar status do bot");
    }
    try {
        await deleteWhatsAppAuthState(userId);
    } catch (error) {
        logger.warn(
            { error, userId },
            "Erro ao limpar estado de autenticação",
        );
    }
    noteWhatsAppFinalDisconnect(userId, "manual", wasConnected);
}

// CONECTAR AO WHATSAPP
export async function connectWhatsApp(
    userId: string,
    options: ConnectOptions = {},
): Promise<void> {
    const method: ConnectionMethod = options.method ?? "qr";
    if (method === "code" && !options.phoneNumber) {
        throw new Error(
            "Número de telefone é obrigatório para conectar com código.",
        );
    }
    const runtime = getSessionRuntime(userId);
    if (runtime.connecting || runtime.sock) {
        return;
    }
    runtime.connecting = true;
    runtime.manualDisconnect = false;
    runtime.reconnectAttempts = 0;
    if (method === "code") {
        runtime.method = "code";
        runtime.pairingPhone = options.phoneNumber;
    } else {
        runtime.method = "qr";
        runtime.pairingPhone = undefined;
        runtime.pairingCode = undefined;
        runtime.pairingExpiresAt = undefined;
    }

    await getOrCreateWhatsAppSession(userId);
    try {
        await updateWhatsAppSessionStatus(userId, "requesting");
    } catch (error) {
        logger.warn({ error, userId }, "Erro ao atualizar status da sessão");
    }
    try {
        const { state, saveCreds } = await useNeonAuthState(userId);
        const { version } = await fetchLatestBaileysVersion();
        const sock = makeWASocket({
            version,
            logger,
            auth: state,
            printQRInTerminal: false,
            connectTimeoutMs: DEFAULT_TIMEOUT_MS,
            defaultQueryTimeoutMs: DEFAULT_TIMEOUT_MS,
            emitOwnEvents: false,
            shouldSyncHistoryMessage: () => false,
            getMessage: async () => undefined,
        });
        runtime.sock = sock;

        sock.ev.on("creds.update", saveCreds);

        sock.ev.on("connection.update", async (update) => {
            const { connection, lastDisconnect, qr } = update;
            console.log("[CONNECTION DEBUG]", {
                userId,
                connection,
                hasQr: !!qr,
                receivedPendingNotifications:
                    update.receivedPendingNotifications,
                isNewLogin: update.isNewLogin,
            });
            if (qr) {
                if (method === "code" && !sock.authState.creds.registered) {
                    try {
                        await issuePairingCode(userId, sock);
                    } catch (error) {
                        logger.warn(
                            { error, userId },
                            "Erro ao gerar código de pareamento",
                        );
                    }
                } else {
                    runtime.currentQr = qr;
                    runtime.qrGeneratedAt = Date.now();
                    runtime.qrImage = await QRCode.toDataURL(qr);
                    qrcode.generate(qr, { small: true });
                    try {
                        await updateWhatsAppSessionStatus(userId, "waiting_qr");
                    } catch (error) {
                        logger.warn(
                            { error, userId },
                            "Erro ao atualizar status da sessão",
                        );
                    }
                }
            }
            if (connection === "open") {
                runtime.currentQr = undefined;
                runtime.qrGeneratedAt = undefined;
                runtime.qrImage = undefined;
                runtime.reconnectAttempts = 0;
                runtime.profilePicture = undefined;
                runtime.manualDisconnect = false;
                runtime.connectedAt = Date.now();
                clearPairing(userId);
                noteWhatsAppOpen(userId, {
                    isNewLogin: update.isNewLogin,
                });
                try {
                    await updateBotStatus(userId, "online");
                } catch (error) {
                    logger.warn(
                        { error, userId },
                        "Erro ao atualizar status do bot",
                    );
                }
                try {
                    const phoneNumber = getWhatsAppPhoneNumber(userId);
                    if (phoneNumber) {
                        await updateWhatsAppPhoneNumber(userId, phoneNumber);
                    }
                    await updateWhatsAppSessionStatus(userId, "connected");
                } catch (error) {
                    logger.warn(
                        { error, userId },
                        "Erro ao atualizar sessão do WhatsApp",
                    );
                }
                try {
                    await syncGroupsWithRetry(userId, sock);
                } catch (error) {
                    logger.warn(
                        { error, userId },
                        "Erro ao sincronizar grupos do WhatsApp",
                    );
                }
            }
            if (connection === "close") {
                const error = lastDisconnect?.error as Boom | undefined;
                const statusCode = error?.output?.statusCode;
                const shouldReconnect =
                    statusCode !== DisconnectReason.loggedOut;
                const wasConnected = Boolean(runtime.connectedAt);
                if (runtime.sock === sock) {
                    runtime.sock = undefined;
                    runtime.connectedAt = undefined;
                    runtime.qrImage = undefined;
                }
                if (runtime.manualDisconnect) {
                    clearPairing(userId);
                    try {
                        await updateBotStatus(userId, "offline");
                    } catch (error) {
                        logger.warn(
                            { error, userId },
                            "Erro ao atualizar status do bot",
                        );
                    }
                    noteWhatsAppFinalDisconnect(userId, "manual", wasConnected);
                    return;
                }
                try {
                    await updateBotStatus(userId, "offline");
                } catch (error) {
                    logger.warn(
                        { error, userId },
                        "Erro ao atualizar status do bot",
                    );
                }
                if (!shouldReconnect) {
                    clearPairing(userId);
                    try {
                        await deleteWhatsAppAuthState(userId);
                    } catch (error) {
                        logger.warn(
                            { error, userId },
                            "Erro ao limpar estado de autenticação",
                        );
                    }
                    try {
                        await updateWhatsAppSessionStatus(
                            userId,
                            "disconnected",
                        );
                    } catch (error) {
                        logger.warn(
                            { error, userId },
                            "Erro ao atualizar status da sessão",
                        );
                    }
                    noteWhatsAppFinalDisconnect(
                        userId,
                        "logged_out",
                        wasConnected,
                    );
                    return;
                }
                if (
                    typeof runtime.reconnectAttempts === "number" &&
                    runtime.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS
                ) {
                    logger.warn(
                        { userId },
                        "Máximo de tentativas de reconexão atingido",
                    );
                    noteWhatsAppFinalDisconnect(
                        userId,
                        "reconnect_exhausted",
                        wasConnected,
                    );
                    return;
                }
                noteWhatsAppTransientClose(userId, wasConnected);
                runtime.reconnectAttempts =
                    (runtime.reconnectAttempts ?? 0) + 1;
                const reconnectDelay = Math.min(
                    RECONNECT_BASE_DELAY * 2 ** runtime.reconnectAttempts,
                    30_000,
                );
                await delay(reconnectDelay);
                if (!runtime.manualDisconnect) {
                    runtime.connecting = false;
                    await connectWhatsApp(userId);
                }
            }
        });

        sock.ev.on("messages.upsert", async ({ messages }) => {
            for (const message of messages) {
                await handleMessages(
                    sock,
                    userId,
                    message,
                );
            }
        });

        sock.ev.on("group-participants.update", async (update) => {
            try {
                await handleWelcome(sock, userId, update);
            } catch (error) {
                logger.warn(
                    { error, userId },
                    "Erro ao processar boas-vindas",
                );
            }
            try {
                await handleGoodbye(sock, userId, update);
            } catch (error) {
                logger.warn(
                    { error, userId },
                    "Erro ao processar despedida",
                );
            }
        });

        sock.ev.on("groups.upsert", async (groups) => {
            try {
                await syncGroupsWithRetry(userId, sock);
            } catch (error) {
                logger.warn(
                    { error, userId },
                    "Erro ao sincronizar grupos do WhatsApp",
                );
            }
        });

        sock.ev.on("groups.update", async () => {
            try {
                await syncGroupsWithRetry(userId, sock);
            } catch (error) {
                logger.warn(
                    { error, userId },
                    "Erro ao sincronizar grupos do WhatsApp",
                );
            }
        });

        sock.ev.on("group-participants.update", async () => {
            try {
                await syncGroupsWithRetry(userId, sock);
            } catch (error) {
                logger.warn(
                    { error, userId },
                    "Erro ao sincronizar grupos do WhatsApp",
                );
            }
        });
    } catch (error) {
        try {
            await updateWhatsAppSessionStatus(userId, "error");
        } catch (statusError) {
            logger.warn(
                { error: statusError, userId },
                "Erro ao atualizar status da sessão",
            );
        }
        logger.error(
            { error, userId },
            "Erro ao iniciar conexão com o WhatsApp",
        );
        throw error;
    } finally {
        runtime.connecting = false;
    }
}
