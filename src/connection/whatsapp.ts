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
import { isGroupJid } from "../utils/group.js";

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
    profilePicture?: string;
    reconnectAttempts?: number;
    onDisconnect?: () => void;
};

const sessions = new Map<string, SessionRuntime>();
const DEFAULT_TIMEOUT_MS = 120_000;
const SESSION_TIMEOUT_MS = 60_000;
const AUTH_DIR = process.env.WHATSAPP_AUTH_DIR ?? "/data/whatsapp-sessions";
const RECONNECT_BASE_DELAY = 1000;
const MAX_RECONNECT_ATTEMPTS = 10;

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

// INSTANTE DA CONEXÃO

/**
 * Instante (ms) em que a conexão atual do WhatsApp foi estabelecida,
 * ou null quando não há conexão ativa. Usado pelos comandos de ping
 * e de informações para calcular há quanto tempo o bot está on-line.
 */
export function getWhatsAppConnectedAt(userId: string): number | null {
    return sessions.get(userId)?.connectedAt ?? null;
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
    runtime.sock = undefined;
    runtime.connectedAt = undefined;
    runtime.currentQr = undefined;
    runtime.qrGeneratedAt = undefined;
    runtime.reconnectAttempts = 0;
    try {
        if (sock) {
            sock.ev.removeAllListeners("connection.update");
            await sock.logout();
        }
    } catch (error) {
        logger.warn({ error, userId }, "Erro ao desconectar sessão");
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
}

// CONECTAR AO WHATSAPP

export async function connectWhatsApp(userId: string): Promise<void> {
    const runtime = getSessionRuntime(userId);
    if (runtime.connecting || runtime.sock) {
        return;
    }
    runtime.connecting = true;
    runtime.manualDisconnect = false;
    runtime.reconnectAttempts = 0;

    const session = await getOrCreateWhatsAppSession(userId);

    try {
        const { state, saveCreds } = await useAuthStateFromDatabase(
            userId,
            session,
        );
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
                runtime.currentQr = qr;
                runtime.qrGeneratedAt = Date.now();
                qrcode.generate(qr, { small: true });
                try {
                    await updateWhatsAppSessionStatus(userId, "qr_pending");
                } catch (error) {
                    logger.warn(
                        { error, userId },
                        "Erro ao atualizar status da sessão",
                    );
                }
            }

            if (connection === "open") {
                runtime.currentQr = undefined;
                runtime.qrGeneratedAt = undefined;
                runtime.reconnectAttempts = 0;
                runtime.profilePicture = undefined;
                runtime.manualDisconnect = false;
                runtime.connectedAt = Date.now();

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
                    await syncWhatsAppGroups(userId, sock);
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

                if (runtime.sock === sock) {
                    runtime.sock = undefined;
                    runtime.connectedAt = undefined;
                }

                if (runtime.manualDisconnect) {
                    try {
                        await updateBotStatus(userId, "offline");
                    } catch (error) {
                        logger.warn(
                            { error, userId },
                            "Erro ao atualizar status do bot",
                        );
                    }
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
                    return;
                }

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
            if (update.action === "add") {
                for (const participant of update.participants) {
                    if (isGroupJid(participant)) {
                        continue;
                    }
                    await handleWelcome(sock, update.id, participant);
                }
            } else if (update.action === "remove") {
                for (const participant of update.participants) {
                    if (isGroupJid(participant)) {
                        continue;
                    }
                    await handleGoodbye(sock, update.id, participant);
                }
            }
        });

        sock.ev.on("groups.upsert", async (groups) => {
            try {
                await syncWhatsAppGroups(userId, sock);
            } catch (error) {
                logger.warn(
                    { error, userId },
                    "Erro ao sincronizar grupos do WhatsApp",
                );
            }
        });

        sock.ev.on("groups.update", async () => {
            try {
                await syncWhatsAppGroups(userId, sock);
            } catch (error) {
                logger.warn(
                    { error, userId },
                    "Erro ao sincronizar grupos do WhatsApp",
                );
            }
        });

        sock.ev.on("groups.participants.update", async () => {
            try {
                await syncWhatsAppGroups(userId, sock);
            } catch (error) {
                logger.warn(
                    { error, userId },
                    "Erro ao sincronizar grupos do WhatsApp",
                );
            }
        });
    } catch (error) {
        logger.error(
            { error, userId },
            "Erro ao iniciar conexão com o WhatsApp",
        );
        throw error;
    } finally {
        runtime.connecting = false;
    }
}
