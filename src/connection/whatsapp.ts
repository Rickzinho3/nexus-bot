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
};

export interface ProfilePicture {
    contentType: string;
    data: string;
}

const sessions = new Map<string, SessionRuntime>();
const connectingUsers = new Set<string>();

/** Tempo máximo de espera para download da foto de perfil. */
const PROFILE_PICTURE_TIMEOUT_MS = 3000;
/** Tempo de cache da foto de perfil. */
const PROFILE_PICTURE_CACHE_MS = 60000;
/** Tamanho máximo aceito para a foto de perfil (300 KB). */
const PROFILE_PICTURE_MAX_BYTES = 300 * 1024;
/** Tipos de imagem aceitos para a foto de perfil. */
const PROFILE_PICTURE_CONTENT_TYPES = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
]);

const BOT_STARTED_AT = Date.now();

// Tempo de espera entre gerações de QR Code.
const QR_CODE_COOLDOWN_MS = 20_000;
// Número máximo de tentativas de QR Code antes de desconectar.
const QR_CODE_MAX_ATTEMPTS = 15;
const RECONNECT_COOLDOWN_MS = 1000;
const INITIAL_RECONNECT_DELAY_MS = 5000;

export function getWhatsAppPhoneNumber(userId: string): string | null {
    const session = sessions.get(userId);
    const jid = session?.sock?.user?.id;
    if (!jid) return null;
    const match = jid.match(/^(\d+)@/);
    return match ? match[1] : null;
}

export function getCurrentQr(userId: string): string | null {
    const session = sessions.get(userId);
    if (!session?.currentQr) return null;
    return session.currentQr;
}

export function getWhatsAppStatus(userId: string): "connected" | "disconnected" {
    const session = sessions.get(userId);
    return session?.sock?.user ? "connected" : "disconnected";
}

export function isWhatsAppConnected(userId: string): boolean {
    return getWhatsAppStatus(userId) === "connected";
}

export function getWhatsAppConnectionInfo(userId: string): {
    connected: boolean;
    connectedAt: number | null;
    uptimeSeconds: number;
} {
    const session = sessions.get(userId);
    const connected = !!session?.sock?.user;
    const connectedAt = connected ? (session?.connectedAt ?? null) : null;
    const uptimeSeconds = Math.floor((Date.now() - BOT_STARTED_AT) / 1000);
    return { connected, connectedAt, uptimeSeconds };
}

async function setBotStatus(userId: string, online: boolean): Promise<void> {
    try {
        await updateBotStatus(userId, online);
    } catch (error) {
        logger.warn("Falha ao atualizar o status do bot", { userId, error });
    }
}

export function getSessionRuntime(userId: string): SessionRuntime | undefined {
    return sessions.get(userId);
}

export function isWhatsAppConnecting(userId: string): boolean {
    return connectingUsers.has(userId);
}

async function createConnection(userId: string): Promise<WASocket> {
    const { state, saveCreds } = await useNeonAuthState(userId);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        logger,
        printQRInTerminal: false,
        auth: state,
        browser: ["Nexus Bot", "Chrome", "1.0.0"],
        syncFullHistory: false,
        markOnlineOnConnect: true,
        connectTimeoutMs: 60_000,
        keepAliveIntervalMs: 10_000,
        retryRequestDelayMs: 250,
        defaultQueryTimeoutMs: 60_000,
    });

    sock.ev.on("creds.update", saveCreds);
    return sock;
}

export async function stopWhatsApp(userId: string): Promise<void> {
    const session = sessions.get(userId);
    if (!session) {
        return;
    }

    const sock = session.sock;
    setBotStatus(false);
    session.status = "disconnected";

    try {
        await sock.logout();
    } catch (error) {
        logger.warn("Falha ao encerrar a sessão do WhatsApp", { userId, error });
    }

    try {
        await clearWhatsAppAuthState(userId);
    } catch (error) {
        logger.warn("Falha ao limpar o estado de autenticação do WhatsApp", { userId, error });
    }

    sessions.delete(userId);

    logger.info("WhatsApp desconectado", { userId });
}

export async function disconnectWhatsApp(userId: string): Promise<void> {
    const session = sessions.get(userId);
    if (!session) {
        return;
    }

    session.manualDisconnect = true;
    await stopWhatsApp(userId);
}

export async function connectWhatsApp(userId: string): Promise<void> {
    if (isWhatsAppConnected(userId)) {
        return;
    }

    if (connectingUsers.has(userId)) {
        return;
    }

    connectingUsers.add(userId);

    try {
        const session: SessionRuntime = {
            userId,
            connecting: true,
            manualDisconnect: false,
        };
        sessions.set(userId, session);

        let sock = await createConnection(userId);
        session.sock = sock;
        registerWhatsAppListeners(userId, sock);

        const ensureSession = async () => {
            await getOrCreateWhatsAppSession(userId);
        };

        let reconnectAttempts = 0;

        const handleConnectionUpdate = async (update: {
            connection?: string;
            lastDisconnect?: { error?: unknown };
            qr?: string;
        }) => {
            const { connection, lastDisconnect, qr } = update;
            if (qr) {
                const now = Date.now();
                if (
                    session.qrGeneratedAt &&
                    now - session.qrGeneratedAt < QR_CODE_COOLDOWN_MS
                ) {
                    return;
                }
                session.qrGeneratedAt = now;
                session.currentQr = qr;
                qrcode.generate(qr, { small: true });
                logger.info("QR Code gerado. Escaneie com o WhatsApp.", { userId });

                try {
                    const qrImage = await QRCode.toDataURL(qr);
                    logger.info("QR Code (imagem)", { userId, qrImage });
                } catch (error) {
                    logger.warn("Falha ao gerar imagem do QR Code", { userId, error });
                }
                return;
            }

            if (connection === "close") {
                const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode;
                const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

                session.sock = undefined;
                session.currentQr = undefined;
                session.qrGeneratedAt = undefined;
                session.connectedAt = undefined;

                if (session.manualDisconnect) {
                    logger.info("Desconexão manual, não reconectando", { userId });
                    return;
                }

                if (statusCode === DisconnectReason.loggedOut) {
                    logger.info("Sessão encerrada (loggedOut), limpando credenciais", {
                        userId,
                    });
                    await clearWhatsAppAuthState(userId);
                    sessions.delete(userId);
                    await setBotStatus(userId, false);
                    try {
                        await updateWhatsAppSessionStatus(userId, "disconnected");
                    } catch (error) {
                        logger.warn("Falha ao atualizar o status da sessão", { userId, error });
                    }
                    return;
                }

                if (shouldReconnect) {
                    reconnectAttempts++;
                    const delay = Math.min(
                        INITIAL_RECONNECT_DELAY_MS * reconnectAttempts,
                        60_000,
                    );
                    logger.warn("Conexão fechada, tentando reconectar", {
                        userId,
                        statusCode,
                        attempt: reconnectAttempts,
                        delayMs: delay,
                    });
                    scheduleReconnect(userId, delay);
                }
            }

            if (connection === "open") {
                session.connecting = false;
                session.connectedAt = Date.now();
                session.currentQr = undefined;
                session.qrGeneratedAt = undefined;
                reconnectAttempts = 0;
                const phoneNumber = getWhatsAppPhoneNumber(userId);
                logger.info("WhatsApp conectado", { userId, phoneNumber });
                await ensureSession();
                await setBotStatus(userId, true);
                try {
                    await updateWhatsAppSessionStatus(userId, "connected");
                } catch (error) {
                    logger.warn("Falha ao atualizar o status da sessão", { userId, error });
                }
                try {
                    if (phoneNumber) {
                        await updateWhatsAppPhoneNumber(userId, phoneNumber);
                    }
                } catch (error) {
                    logger.warn("Falha ao atualizar o número do WhatsApp", { userId, error });
                }
                try {
                    await syncWhatsAppGroups(userId);
                } catch (error) {
                    logger.warn("Falha ao sincronizar grupos do WhatsApp", { userId, error });
                }
                // Carrega a foto de perfil em segundo plano para o cache
                loadProfilePicture(userId).catch(() => {});
            }
        };

        sock.ev.on("connection.update", handleConnectionUpdate);
        sock.ev.on("messages.upsert", async (messageUpdate) => {
            try {
                await handleMessages(sock, messageUpdate, userId);
            } catch (error) {
                logger.warn("Falha ao processar mensagens", { userId, error });
            }
        });

        sock.ev.on("group-participants.update", async (update) => {
            try {
                if (update.action === "add") {
                    await handleWelcome(sock, update, userId);
                } else if (update.action === "remove") {
                    await handleGoodbye(sock, update, userId);
                }
            } catch (error) {
                logger.warn("Falha ao processar evento de participante", { userId, error });
            }
        });
    } catch (error) {
        logger.warn("Falha ao conectar o WhatsApp", { userId, error });
        sessions.delete(userId);
    } finally {
        connectingUsers.delete(userId);
    }
}

export async function requestNewQrCode(userId: string): Promise<void> {
    const session = sessions.get(userId);
    if (!session) {
        await connectWhatsApp(userId);
        return;
    }

    if (session.currentQr) {
        return;
    }

    const now = Date.now();
    if (session.qrGeneratedAt && now - session.qrGeneratedAt < QR_CODE_COOLDOWN_MS) {
        return;
    }

    session.qrGeneratedAt = undefined;
    await stopWhatsApp(userId);
    await connectWhatsApp(userId);
}

const profilePictureCache = new Map<string, { picture: ProfilePicture | null; expiresAt: number }>();

async function loadProfilePicture(userId: string): Promise<ProfilePicture | null> {
    const cached = profilePictureCache.get(userId);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.picture;
    }

    const session = sessions.get(userId);
    if (!session?.sock) {
        return null;
    }

    const picture = await downloadProfilePicture(userId, session.sock);
    profilePictureCache.set(userId, {
        picture,
        expiresAt: Date.now() + PROFILE_PICTURE_CACHE_MS,
    });
    return picture;
}

export async function getWhatsAppProfilePicture(userId: string): Promise<ProfilePicture | null> {
    return loadProfilePicture(userId);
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
        if (Number.isFinite(contentLength) && contentLength > PROFILE_PICTURE_MAX_BYTES) {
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

function getCachedProfilePicture(userId: string): ProfilePicture | null | undefined {
    const cached = profilePictureCache.get(userId);
    if (!cached || cached.expiresAt <= Date.now()) {
        return undefined;
    }
    return cached.picture;
}

export async function getWhatsAppProfilePictureByNumber(
    userId: string,
    phoneNumber: string,
): Promise<ProfilePicture | null> {
    const session = sessions.get(userId);
    if (!session?.sock) {
        return null;
    }
    const cached = getCachedProfilePicture(`${userId}:${phoneNumber}`);
    if (cached !== undefined) {
        return cached;
    }
    try {
        const url = await session.sock.profilePictureUrl(
            `${phoneNumber}@s.whatsapp.net`,
            "image",
            PROFILE_PICTURE_TIMEOUT_MS,
        );
        if (!url) {
            profilePictureCache.set(`${userId}:${phoneNumber}`, {
                picture: null,
                expiresAt: Date.now() + PROFILE_PICTURE_CACHE_MS,
            });
            return null;
        }
        const response = await fetch(url, {
            signal: AbortSignal.timeout(PROFILE_PICTURE_TIMEOUT_MS),
        });
        if (!response.ok) {
            return null;
        }
        const contentLength = Number(response.headers.get("content-length"));
        if (Number.isFinite(contentLength) && contentLength > PROFILE_PICTURE_MAX_BYTES) {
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
        const picture: ProfilePicture = { contentType, data: buffer.toString("base64") };
        profilePictureCache.set(`${userId}:${phoneNumber}`, {
            picture,
            expiresAt: Date.now() + PROFILE_PICTURE_CACHE_MS,
        });
        return picture;
    } catch {
        return null;
    }
}

export async function getWhatsAppContactInfo(
    userId: string,
    phoneNumber: string,
): Promise<{
    name: string | null;
    profilePicture: ProfilePicture | null;
    isBlocked: boolean;
}> {
    const session = sessions.get(userId);
    if (!session?.sock) {
        return { name: null, profilePicture: null, isBlocked: false };
    }
    try {
        const [contactInfo, profilePicture] = await Promise.all([
            session.sock.onWhatsApp(`${phoneNumber}@s.whatsapp.net`),
            getWhatsAppProfilePictureByNumber(userId, phoneNumber),
        ]);
        const contact = contactInfo?.[0];
        return {
            name: contact?.notify ?? null,
            profilePicture,
            isBlocked: contact?.isBusiness ?? false,
        };
    } catch {
        return { name: null, profilePicture: null, isBlocked: false };
    }
}

function registerWhatsAppListeners(userId: string, sock: WASocket): void {
    sock.ev.on("messages.upsert", async (messageUpdate) => {
        try {
            await handleMessages(sock, messageUpdate, userId);
        } catch (error) {
            logger.warn("Falha ao processar mensagens", { userId, error });
        }
    });

    sock.ev.on("group-participants.update", async (update) => {
        try {
            if (update.action === "add") {
                await handleWelcome(sock, update, userId);
            } else if (update.action === "remove") {
                await handleGoodbye(sock, update, userId);
            }
        } catch (error) {
            logger.warn("Falha ao processar evento de participante", { userId, error });
        }
    });
}

export function getWhatsAppSocket(userId: string): WASocket | undefined {
    return sessions.get(userId)?.sock;
}

export function getSessionJid(userId: string): string | undefined {
    return sessions.get(userId)?.sock?.user?.id;
}

export function normalizeJid(jid: string | undefined): string {
    if (!jid) return "";
    return jidNormalizedUser(jid);
}

export function getWhatsAppUserId(userId: string): string {
    const session = sessions.get(userId);
    if (!session?.sock?.user) {
        return userId;
    }
    return normalizeJid(session.sock.user.id);
}

export function extractGroupId(groupJid: string): string {
    return groupJid.replace("@g.us", "");
}

function scheduleReconnect(userId: string, delayMs: number): void {
    setTimeout(async () => {
        const session = sessions.get(userId);
        if (!session) {
            return;
        }
        if (session.manualDisconnect) {
            return;
        }
        try {
            const sock = await createConnection(userId);
            session.sock = sock;
            registerWhatsAppListeners(userId, sock);
        } catch (error) {
            logger.warn("Falha ao reconectar o WhatsApp", { userId, error });
        }
    }, delayMs);
}

export async function clearWhatsAppAuthState(userId: string): Promise<void> {
    try {
        await deleteWhatsAppAuthState(userId);
    } catch (error) {
        logger.warn("Falha ao limpar o estado de autenticação", { userId, error });
    }
}

export async function getSessionProfilePicture(userId: string): Promise<ProfilePicture | null> {
    const session = sessions.get(userId);
    if (!session?.sock) {
        return null;
    }
    return getWhatsAppProfilePicture(userId);
}
