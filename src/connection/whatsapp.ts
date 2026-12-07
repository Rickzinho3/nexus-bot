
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
    deleteWhatsAppAuthState
} from "../database/whatsapp-sessions.js";

import { useNeonAuthState } from "./neon-auth-state.js";

const logger = pino({ level: "warn" });

interface SessionRuntime {
    sock?: WASocket;
    heartbeat?: NodeJS.Timeout;
    reconnectTimeout?: NodeJS.Timeout;
    offlineBatchInterval?: NodeJS.Timeout;
    groupSyncInterval?: NodeJS.Timeout;
    isConnecting: boolean;
    qrImage?: string;
    qrValue?: string;
    manualDisconnect: boolean;
    /** Como o usuário quer autenticar: QR Code ou código de conexão. */
    method: ConnectionMethod;
    /** Número (só dígitos) que receberá o código de conexão. */
    pairingPhone?: string;
    pairingCode?: string;
    pairingExpiresAt?: number;
    /** Foto de perfil em cache (null = a conta não tem foto ou ela não é visível). */
    profilePicture?: { picture: ProfilePicture | null; fetchedAt: number };
    profilePictureLoading?: Promise<ProfilePicture | null>;
}

export interface ProfilePicture {
    contentType: string;
    /** Imagem em base64. */
    data: string;
}

const PROFILE_PICTURE_TTL_MS = 60 * 60 * 1000;
const PROFILE_PICTURE_MISS_TTL_MS = 5 * 60 * 1000;
const PROFILE_PICTURE_MAX_BYTES = 200 * 1024;

export type ConnectionMethod = "qr" | "code";

/** O código de conexão do WhatsApp vale por pouco tempo; usamos uma janela conservadora. */
const PAIRING_CODE_TTL_MS = 2 * 60 * 1000;

const sessions = new Map<string, SessionRuntime>();

function logTime(): string {
    return new Date().toLocaleTimeString("pt-BR");
}

function getRuntime(userId: string): SessionRuntime {
    let runtime = sessions.get(userId);

    if (!runtime) {
        runtime = {
            isConnecting: false,
            manualDisconnect: false,
            method: "qr",
        };

        sessions.set(userId, runtime);
    }

    return runtime;
}

function stopOfflineBatchLoop(runtime: SessionRuntime): void {
    if (runtime.offlineBatchInterval) {
        clearInterval(runtime.offlineBatchInterval);
        runtime.offlineBatchInterval = undefined;
    }
}

function stopHeartbeat(runtime: SessionRuntime): void {
    if (runtime.heartbeat) {
        clearInterval(runtime.heartbeat);
        runtime.heartbeat = undefined;
    }
}

function stopGroupSyncLoop(runtime: SessionRuntime): void {
    if (runtime.groupSyncInterval) {
        clearInterval(runtime.groupSyncInterval);
        runtime.groupSyncInterval = undefined;
    }
}

async function syncGroupsWithRetry(
    userId: string,
    sock: WASocket,
): Promise<void> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
            const groups = await sock.groupFetchAllParticipating();
            const whatsappGroups = Object.values(groups);

            await syncWhatsAppGroups(userId, whatsappGroups);

            console.log(
                `[GROUP SYNC] ${whatsappGroups.length} grupos sincronizados para ${userId}.`,
            );
            return;
        } catch (error) {
            lastError = error;
            console.error(
                `[GROUP SYNC] Falha na tentativa ${attempt}/3 para ${userId}:`,
                error,
            );

            if (attempt < 3) {
                await new Promise((resolve) =>
                    setTimeout(resolve, attempt * 2_000),
                );
            }
        }
    }

    throw lastError;
}

// SOCKET DA SESSÃO

export function getWhatsAppSocket(
    userId: string,
): WASocket | undefined {
    return sessions.get(userId)?.sock;
}

// QR CODE DA SESSÃO

export function getWhatsAppQR(
    userId: string,
): string | null {
    return sessions.get(userId)?.qrImage ?? null;
}

export function getWhatsAppQRValue(
    userId: string,
): string | null {
    return sessions.get(userId)?.qrValue ?? null;
}

// PERFIL DA CONTA CONECTADA

/** Nome de perfil (pushName) da conta conectada, se o WhatsApp já informou. */
export function getWhatsAppProfileName(
    userId: string,
): string | null {
    const name = sessions.get(userId)?.sock?.user?.name?.trim();

    return name ? name.slice(0, 100) : null;
}

async function downloadProfilePicture(
    url: string,
): Promise<ProfilePicture | null> {
    if (!url.startsWith("https://")) return null;

    const response = await fetch(url, {
        signal: AbortSignal.timeout(8000),
        redirect: "error",
    });

    const contentType = response.headers.get("content-type") ?? "";

    if (!response.ok || !/^image\/(jpeg|png|webp)/.test(contentType)) {
        return null;
    }

    const buffer = Buffer.from(await response.arrayBuffer());

    if (buffer.byteLength === 0 || buffer.byteLength > PROFILE_PICTURE_MAX_BYTES) {
        return null;
    }

    return {
        contentType: contentType.split(";")[0]!.trim(),
        data: buffer.toString("base64"),
    };
}

async function loadProfilePicture(
    sock: WASocket,
): Promise<ProfilePicture | null> {
    const jid = sock.user?.id ? jidNormalizedUser(sock.user.id) : undefined;

    if (!jid) return null;

    // Tenta a imagem completa; se for pesada demais, cai para a miniatura.
    for (const type of ["image", "preview"] as const) {
        try {
            const url = await sock.profilePictureUrl(jid, type);
            const picture = url ? await downloadProfilePicture(url) : null;

            if (picture) return picture;
        } catch {
            // Sem foto, ou privacidade restrita: tratado como "sem foto".
            return null;
        }
    }

    return null;
}

/**
 * Foto de perfil da conta conectada, com cache. A URL do WhatsApp expira,
 * então o bot baixa a imagem e a entrega pronta ao painel.
 */
export async function getWhatsAppProfilePicture(
    userId: string,
): Promise<ProfilePicture | null> {
    const runtime = sessions.get(userId);
    const sock = runtime?.sock;

    if (!runtime || !sock?.ws.isOpen || !sock.user) return null;

    const cached = runtime.profilePicture;

    if (cached) {
        const ttl = cached.picture ? PROFILE_PICTURE_TTL_MS : PROFILE_PICTURE_MISS_TTL_MS;

        if (Date.now() - cached.fetchedAt < ttl) return cached.picture;
    }

    runtime.profilePictureLoading ??= loadProfilePicture(sock)
        .then((picture) => {
            runtime.profilePicture = { picture, fetchedAt: Date.now() };
            return picture;
        })
        .finally(() => {
            runtime.profilePictureLoading = undefined;
        });

    return runtime.profilePictureLoading;
}

// CÓDIGO DE CONEXÃO DA SESSÃO

function clearPairing(runtime: SessionRuntime): void {
    runtime.pairingCode = undefined;
    runtime.pairingExpiresAt = undefined;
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

    if (!runtime?.pairingCode || !runtime.pairingExpiresAt) return null;

    return {
        code: runtime.pairingCode,
        expiresAt: new Date(runtime.pairingExpiresAt).toISOString(),
    };
}

/** "ABCD1234" -> "ABCD-EFGH" */
function formatPairingCode(code: string): string {
    const clean = code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

async function issuePairingCode(
    userId: string,
    runtime: SessionRuntime,
    sock: WASocket,
): Promise<void> {
    const phone = runtime.pairingPhone;

    if (!phone) {
        throw new Error("Número de telefone ausente para o código de conexão.");
    }

    const code = await sock.requestPairingCode(phone);

    runtime.pairingCode = formatPairingCode(code);
    runtime.pairingExpiresAt = Date.now() + PAIRING_CODE_TTL_MS;
    runtime.qrImage = undefined;
    runtime.qrValue = undefined;

    console.log(
        `[${logTime()}] [CONNECTION] Código de conexão gerado para ${userId}.`,
    );

    await updateWhatsAppSessionStatus(userId, "waiting_qr");
}

/**
 * Converte o identificador do WhatsApp para o formato internacional (+E.164).
 * Ignora LIDs, que não são o número de telefone.
 */
export function toInternationalPhone(
    value: string | undefined | null,
): string | null {
    if (!value) return null;

    const trimmed = value.trim();

    if (!trimmed || trimmed.toLowerCase().includes("@lid")) {
        return null;
    }

    const localPart = trimmed.split("@")[0]?.split(":")[0] ?? "";
    const digits = localPart.replace(/\D/g, "");

    if (!/^[1-9]\d{7,14}$/.test(digits)) {
        return null;
    }

    return `+${digits}`;
}

export function getWhatsAppPhoneNumber(
    userId: string,
): string | null {
    const user = sessions.get(userId)?.sock?.user;

    if (!user) return null;

    return (
        toInternationalPhone(user.phoneNumber) ??
        toInternationalPhone(user.id)
    );
}

// DESCONECTAR SESSÃO

export async function stopWhatsApp(
    userId: string,
): Promise<void> {
    if (!userId?.trim()) {
        throw new Error("[CONNECTION] userId inválido.");
    }

    const runtime = sessions.get(userId);

    if (!runtime) {
        await updateBotStatus(userId, "offline");
        await updateWhatsAppSessionStatus(userId, "disconnected");
        return;
    }

    runtime.manualDisconnect = true;
    runtime.qrImage = undefined;
    runtime.qrValue = undefined;
    clearPairing(runtime);

    if (runtime.reconnectTimeout) {
        clearTimeout(runtime.reconnectTimeout);
        runtime.reconnectTimeout = undefined;
    }

    stopHeartbeat(runtime);
    stopOfflineBatchLoop(runtime);
    stopGroupSyncLoop(runtime);

    const sock = runtime.sock;
    runtime.sock = undefined;

    if (sock) {
        sock.end(undefined);
    }

    await updateBotStatus(userId, "offline");
    await updateWhatsAppSessionStatus(userId, "disconnected");

    console.log(
        `[${logTime()}] [CONNECTION] Desconexão solicitada: ${userId}`,
    );
}

// CONECTAR WHATSAPP

export interface ConnectOptions {
    method?: ConnectionMethod;
    /** Número no formato +E.164; obrigatório para o método "code". */
    phoneNumber?: string;
}

export async function connectWhatsApp(
    userId: string,
    options: ConnectOptions = {},
): Promise<void> {
    if (!userId?.trim()) {
        throw new Error("[CONNECTION] userId inválido.");
    }

    const runtime = getRuntime(userId);

    if (options.method) {
        if (options.method !== runtime.method) clearPairing(runtime);
        runtime.method = options.method;
    }

    if (options.phoneNumber) {
        runtime.pairingPhone = options.phoneNumber.replace(/\D/g, "");
    }

    if (runtime.method === "code" && !runtime.pairingPhone) {
        throw new Error("[CONNECTION] Informe o número para usar o código de conexão.");
    }

    if (runtime.isConnecting) {
        return;
    }

    if (runtime.sock?.ws.isOpen) {
        // Sessão ainda não autenticada: o usuário pediu um novo código.
        if (
            runtime.method === "code" &&
            options.method === "code" &&
            !runtime.sock.authState.creds.registered
        ) {
            await issuePairingCode(userId, runtime, runtime.sock);
            return;
        }

        console.log(
            `[${logTime()}] [CONNECTION] Usuário ${userId} já está conectado.`,
        );
        return;
    }

    runtime.isConnecting = true;
    runtime.manualDisconnect = false;

    try {
        if (runtime.reconnectTimeout) {
            clearTimeout(runtime.reconnectTimeout);
            runtime.reconnectTimeout = undefined;
        }

        await getOrCreateWhatsAppSession(userId);
        await updateWhatsAppSessionStatus(userId, "requesting");

        const { state, saveCreds } = await useNeonAuthState(userId);

        let version: [number, number, number] | undefined;

        try {
            const latest = await fetchLatestBaileysVersion();
            version = latest.version;

            console.log(
                `[${logTime()}] [CONNECTION] Versão WA Web: ${version.join(".")}`,
            );
        } catch (error) {
            console.warn(
                `[${logTime()}] [CONNECTION] Falha ao buscar versão mais recente, usando padrão:`,
                error,
            );
        }

        const sock = makeWASocket({
            auth: state,
            logger,
            markOnlineOnConnect: false,
            syncFullHistory: false,
            ...(version ? { version } : {}),
        });

        runtime.sock = sock;

        // Cada socket pede o código uma única vez; "novo código" reaproveita o socket.
        let pairingRequested = false;

        sock.ev.on("creds.update", saveCreds);

        // FILA DE MENSAGENS OFFLINE

        sock.ws.on("CB:ib", (node) => {
            const preview = Array.isArray(node.content)
                ? node.content.find(
                    (content: { tag: string }) =>
                        content?.tag === "offline_preview",
                )
                : undefined;

            if (!preview) return;

            const total = Number(preview.attrs?.count ?? 0);

            console.log(
                `[${logTime()}] [CONNECTION] Fila offline detectada: ${total} itens.`,
            );

            if (total > 100 && !runtime.offlineBatchInterval) {
                runtime.offlineBatchInterval = setInterval(() => {
                    if (!sock.ws.isOpen) {
                        stopOfflineBatchLoop(runtime);
                        return;
                    }

                    void sock.sendNode({
                        tag: "ib",
                        attrs: {},
                        content: [
                            {
                                tag: "offline_batch",
                                attrs: { count: "100" },
                            },
                        ],
                    }).catch((error) => {
                        console.error(
                            `[${logTime()}] [CONNECTION] Erro ao solicitar lote offline:`,
                            error,
                        );
                    });
                }, 1000);
            }
        });

        // EVENTOS DE CONEXÃO

        sock.ev.on("connection.update", async (update) => {
            const { connection, lastDisconnect, qr } = update;

            console.log("[CONNECTION DEBUG]", {
            userId,
            connection: update.connection ?? null,
            hasQr: Boolean(update.qr),
            receivedPendingNotifications:
                    update.receivedPendingNotifications ?? null,
                isNewLogin: update.isNewLogin ?? null,
            });

            if (update.receivedPendingNotifications !== undefined) {
                console.log(
                    `[${logTime()}] [CONNECTION] Pending notifications:`,
                    update.receivedPendingNotifications,
                );

                if (update.receivedPendingNotifications) {
                    stopOfflineBatchLoop(runtime);
                }
            }

            // QR CODE

            if (qr && runtime.method === "code" && !sock.authState.creds.registered) {
                // Modo código: o evento de QR indica que o socket está pronto para o pareamento.
                if (!pairingRequested) {
                    pairingRequested = true;

                    try {
                        await issuePairingCode(userId, runtime, sock);
                    } catch (error) {
                        pairingRequested = false;
                        console.error(
                            `[${logTime()}] [CONNECTION] Erro ao gerar código de conexão:`,
                            error,
                        );
                        await updateWhatsAppSessionStatus(userId, "error").catch(
                            console.error,
                        );
                    }
                }
            } else if (qr) {
                try {
                    runtime.qrValue = qr;
                    runtime.qrImage = await QRCode.toDataURL(qr);

                    console.log(
                        `\n[${logTime()}] [CONNECTION] QR Code disponível para ${userId}.`,
                    );

                    qrcode.generate(qr, { small: true });

                    await updateWhatsAppSessionStatus(
                        userId,
                        "waiting_qr",
                    );
                } catch (error) {
                    console.error(
                        `[${logTime()}] [CONNECTION] Erro ao gerar QR Code:`,
                        error,
                    );
                }
            }

            // CONECTANDO
            if (connection === "connecting") {
                console.log(
                    `\n[${logTime()}] [CONNECTION] Conectando usuário ${userId} ao WhatsApp...`,
                );

                // Se já existe um QR disponível, mantém o status waiting_qr.
                // Assim, o frontend continua buscando novos QR codes.
                if (!runtime.qrImage && !runtime.pairingCode) {
                    await updateWhatsAppSessionStatus(
                        userId,
                        "connecting",
                    ).catch(console.error);
                }
            }

            // CONECTADO

            if (connection === "open") {
                runtime.qrImage = undefined;
                runtime.qrValue = undefined;
                clearPairing(runtime);
                // Nova conexão: a foto pode ter mudado.
                runtime.profilePicture = undefined;
                runtime.manualDisconnect = false;

                console.log(
                    `\n[${logTime()}] [CONNECTION] WhatsApp conectado! Usuário: ${userId}`,
                );

                console.log(
                    `[${logTime()}] [CONNECTION] Nexus Bot está online.\n`,
                );

                try {
                    await updateWhatsAppSessionStatus(
                        userId,
                        "connected",
                    );

                    const phoneNumber =
                        toInternationalPhone(sock.user?.phoneNumber) ??
                        toInternationalPhone(sock.user?.id);

                    if (phoneNumber) {
                        await updateWhatsAppPhoneNumber(
                            userId,
                            phoneNumber,
                        );
                    }

                    await updateBotStatus(userId, "online");

                    stopHeartbeat(runtime);

                    runtime.heartbeat = setInterval(() => {
                        void updateBotStatus(userId, "online").catch(
                            (error) => {
                                console.error(
                                    `[${logTime()}] [DATABASE] Erro no heartbeat (${userId}):`,
                                    error,
                                );
                            },
                        );
                    }, 30_000);
                } catch (error) {
                    console.error(
                        `[${logTime()}] [DATABASE] Erro ao atualizar status:`,
                        error,
                    );
                }

                try {
                    await syncGroupsWithRetry(userId, sock);

                    stopGroupSyncLoop(runtime);
                    runtime.groupSyncInterval = setInterval(() => {
                        void syncGroupsWithRetry(userId, sock).catch(
                            (error) => {
                                console.error(
                                    `[${logTime()}] [GROUP SYNC] Falha na sincronização periódica de ${userId}:`,
                                    error,
                                );
                            },
                        );
                    }, 5 * 60_000);
                } catch (error) {
                    console.error(
                        `[${logTime()}] [GROUP SYNC] Erro:`,
                        error,
                    );
                }
            }

            // CONEXÃO ENCERRADA

            if (connection === "close") {
                console.log(
                    `\n[${logTime()}] [CONNECTION] Conexão encerrada: ${userId}`,
                );

                stopOfflineBatchLoop(runtime);
                stopHeartbeat(runtime);
                stopGroupSyncLoop(runtime);

                if (runtime.sock === sock) {
                    runtime.sock = undefined;
                }

                try {
                    await updateBotStatus(userId, "offline");
                } catch (error) {
                    console.error(
                        `[${logTime()}] [DATABASE] Erro ao atualizar status:`,
                        error,
                    );
                }

                // DESCONEXÃO MANUAL

                if (runtime.manualDisconnect) {
                    runtime.manualDisconnect = false;
                    runtime.qrImage = undefined;
                    runtime.qrValue = undefined;
                    clearPairing(runtime);

                    await updateWhatsAppSessionStatus(
                        userId,
                        "disconnected",
                    ).catch(console.error);

                    console.log(
                        `[CONNECTION] Sessão ${userId} encerrada manualmente.`,
                    );

                    return;
                }

                const statusCode = (
                    lastDisconnect?.error as Boom
                )?.output?.statusCode;

                const shouldReconnect =
                    statusCode !== DisconnectReason.loggedOut;

                console.log("[CONNECTION] Código:", statusCode);
                console.log("[CONNECTION] Erro:", lastDisconnect?.error);

                if (shouldReconnect) {
                    // O socket novo gera outro código, se ainda for preciso.
                    clearPairing(runtime);

                    await updateWhatsAppSessionStatus(
                        userId,
                        "disconnected",
                    ).catch(console.error);

                    if (!runtime.reconnectTimeout) {
                        console.log(
                            `[CONNECTION] Reconectando ${userId} em 3 segundos...`,
                        );

                        runtime.reconnectTimeout = setTimeout(() => {
                            runtime.reconnectTimeout = undefined;

                            void connectWhatsApp(userId).catch(
                                (error) => {
                                    console.error(
                                        `[CONNECTION] Erro ao reconectar ${userId}:`,
                                        error,
                                    );
                                },
                            );
                        }, 3000);
                    }
                } else {
                    runtime.qrImage = undefined;
                    runtime.qrValue = undefined;
                    clearPairing(runtime);

                    console.log(
                        `[CONNECTION] Sessão rejeitada pelo WhatsApp (${statusCode}).`,
                    );

                    // Remove as credenciais que foram rejeitadas.
                    try {
                        await deleteWhatsAppAuthState(userId);

                        console.log(
                            `[AUTH] Credenciais antigas removidas para ${userId}.`,
                        );
                    } catch (error) {
                        console.error(
                            "[AUTH] Erro ao remover credenciais rejeitadas:",
                            error,
                        );
                    }

                    await updateWhatsAppSessionStatus(
                        userId,
                        "expired",
                    ).catch(console.error);

                    console.log(
                        `[CONNECTION] Será necessário autenticar novamente: ${userId}.`,
                    );
                }
            }
        });

        // RECEBIMENTO DE MENSAGENS

        sock.ev.on("messages.upsert", async (event) => {
            console.log(
                `[${logTime()}] [MESSAGES] Evento recebido: ${event.type} (${event.messages.length} mensagem(ns)).`,
            );

            for (const message of event.messages) {
                if (event.type !== "notify") {
                    continue;
                }

                try {
                    await handleMessages(
                        sock,
                        userId,
                        message,
                    );

                } catch (error) {
                    console.error(
                        `[${logTime()}] [MESSAGES] Erro ao processar mensagem:`,
                        error,
                    );
                }
            }
        });

        // ENTRADA E SAÍDA DE PARTICIPANTES

        sock.ev.on("group-participants.update", async (update) => {
            console.log(
                `\n[${logTime()}] [PARTICIPANTS] Ação: ${update.action} | Grupo: ${update.id} | Usuário: ${userId}`,
            );

            try {
                await handleWelcome(
                    sock,
                    userId,
                    update,
                );
            } catch (error) {
                console.error(
                    `[${logTime()}] [WELCOME] Erro ao processar evento:`,
                    error,
                );
            }

            try {
                await handleGoodbye(
                    sock,
                    userId,
                    update,
                );
            } catch (error) {
                console.error(
                    `[${logTime()}] [GOODBYE] Erro ao processar evento:`,
                    error,
                );
            }
        });

    } catch (error) {
        console.error(
            `[${logTime()}] [CONNECTION] Erro ao iniciar sessão ${userId}:`,
            error,
        );

        await updateWhatsAppSessionStatus(
            userId,
            "error",
        ).catch(console.error);

        throw error;
    } finally {
        runtime.isConnecting = false;
    }
}
