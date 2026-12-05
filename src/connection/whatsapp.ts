
import makeWASocket, {
    DisconnectReason,
    fetchLatestBaileysVersion,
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
    isConnecting: boolean;
    qrImage?: string;
    qrValue?: string;
    manualDisconnect: boolean;
}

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

    if (runtime.reconnectTimeout) {
        clearTimeout(runtime.reconnectTimeout);
        runtime.reconnectTimeout = undefined;
    }

    stopHeartbeat(runtime);
    stopOfflineBatchLoop(runtime);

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

export async function connectWhatsApp(
    userId: string,
): Promise<void> {
    if (!userId?.trim()) {
        throw new Error("[CONNECTION] userId inválido.");
    }

    const runtime = getRuntime(userId);

    if (runtime.isConnecting) {
        return;
    }

    if (runtime.sock?.ws.isOpen) {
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

            if (qr) {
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
                if (!runtime.qrImage) {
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

                // SINCRONIZAÇÃO DE GRUPOS

                try {
                    const groups = await sock.groupFetchAllParticipating();
                    const whatsappGroups = Object.values(groups);

                    console.log(
                        `[GROUP SYNC] ${whatsappGroups.length} grupos encontrados para ${userId}.`,
                    );

                    await syncWhatsAppGroups(
                        userId,
                        whatsappGroups,
                    );

                    console.log(
                        `[GROUP SYNC] Sincronização concluída para ${userId}.`,
                    );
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
                `\n[${logTime()}] [MESSAGES] Evento recebido! Usuário: ${userId}`,
            );

            console.log("[MESSAGES] Tipo:", event.type);
            console.log("[MESSAGES] Quantidade:", event.messages.length);

            for (const message of event.messages) {
                console.log("[MESSAGES] Dados:", {
                    jid: message.key.remoteJid,
                    fromMe: message.key.fromMe,
                    messageId: message.key.id,
                    hasContent: !!message.message,
                });

                if (event.type !== "notify") {
                    console.log(
                        "[MESSAGES] Evento ignorado: não é notify.",
                    );
                    continue;
                }

                try {
                    console.log(
                        "[MESSAGES] Encaminhando para handleMessages...",
                    );

                    await handleMessages(
                        sock,
                        userId,
                        message,
                    );

                    console.log(
                        "[MESSAGES] Processamento concluído.",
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
