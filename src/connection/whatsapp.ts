
import makeWASocket, {
    DisconnectReason,
    fetchLatestBaileysVersion,
    useMultiFileAuthState,
} from "@whiskeysockets/baileys";

import { Boom } from "@hapi/boom";
import pino from "pino";
import qrcode from "qrcode-terminal";
import "dotenv/config";

import { handleMessages } from "../handlers/messages.js";
import { handleWelcome } from "../handlers/welcome.js";
import { handleGoodbye } from "../handlers/goodbye.js";

import { updateBotStatus } from "../database/status.js";
import { syncWhatsAppGroups } from "../database/groups.js";

const logger = pino({ level: "warn" });

let heartbeat: NodeJS.Timeout | undefined;
let reconnectTimeout: NodeJS.Timeout | undefined;
let isConnecting = false;

function logTime(): string {
    return new Date().toLocaleTimeString("pt-BR");
}

export async function connectWhatsApp(): Promise<void> {
    if (isConnecting) {
        return;
    }

    isConnecting = true;

    try {
        if (reconnectTimeout) {
            clearTimeout(reconnectTimeout);
            reconnectTimeout = undefined;
        }

        const { state, saveCreds } = await useMultiFileAuthState("./session");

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

    sock.ev.on("creds.update", saveCreds);

    let offlineBatchInterval: NodeJS.Timeout | undefined;
    const stopOfflineBatchLoop = () => {
        if (offlineBatchInterval) {
            clearInterval(offlineBatchInterval);
            offlineBatchInterval = undefined;
        }
    };

    sock.ws.on("CB:ib", (node) => {
        const preview = Array.isArray(node.content)
            ? node.content.find((c: { tag: string; }) => c?.tag === "offline_preview")
            : undefined;

        if (preview) {
            const total = Number(preview.attrs?.count ?? 0);
            console.log(
                `[${logTime()}] [CONNECTION] Fila offline detectada: ${total} itens.`,
            );

            if (total > 100 && !offlineBatchInterval) {
                offlineBatchInterval = setInterval(() => {
                    if (!sock.ws.isOpen) {
                        stopOfflineBatchLoop();
                        return;
                    }

                    void sock
                        .sendNode({
                            tag: "ib",
                            attrs: {},
                            content: [
                                {
                                    tag: "offline_batch",
                                    attrs: { count: "100" },
                                },
                            ],
                        })
                        .catch((error) => {
                            console.error(
                                `[${logTime()}] [CONNECTION] Erro ao solicitar lote offline:`,
                                error,
                            );
                        });
                }, 1000);
            }
        }
    });

    // CONEXÃO
    sock.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (update.receivedPendingNotifications !== undefined) {
            console.log(
                `[${logTime()}] [CONNECTION] Pending notifications:`,
                update.receivedPendingNotifications,
            );

            if (update.receivedPendingNotifications) {
                stopOfflineBatchLoop();
            }
        }

        if (qr) {
            console.log("\nEscaneie o QR Code abaixo:\n");
            qrcode.generate(qr, { small: true });
        }

        if (connection === "connecting") {
            console.log(`\n[${logTime()}] Conectando ao WhatsApp...`);
        }

        if (connection === "open") {
            console.log(`\n[${logTime()}] WhatsApp conectado com sucesso!`);
            console.log(`[${logTime()}] Nexus Bot está online.\n`);

            try {
                await updateBotStatus("online");

                if (heartbeat) {
                    clearInterval(heartbeat);
                }

                heartbeat = setInterval(() => {
                    void updateBotStatus("online").catch((error) => {
                        console.error(
                            `[${logTime()}] [DATABASE] Erro no heartbeat:`,
                            error,
                        );
                    });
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

                console.log("[GROUP SYNC] Grupos encontrados:");

                for (const group of whatsappGroups) {
                    console.log({
                        id: group.id,
                        subject: group.subject,
                    });
                }

                console.log(
                    `[GROUP SYNC] ${whatsappGroups.length} grupos encontrados no WhatsApp.`,
                );

                await syncWhatsAppGroups(whatsappGroups);

                console.log("[GROUP SYNC] Sincronização concluída.");
            } catch (error) {
                console.error(
                    `[${logTime()}] [GROUP SYNC] Erro:`,
                    error,
                );
            }
        }

        if (connection === "close") {
            console.log(`\n[${logTime()}] Conexão encerrada.`);
            stopOfflineBatchLoop();

            if (heartbeat) {
                clearInterval(heartbeat);
                heartbeat = undefined;
            }

            try {
                await updateBotStatus("offline");
            } catch (error) {
                console.error(
                    `[${logTime()}] [DATABASE] Erro ao atualizar status:`,
                    error,
                );
            }

            const statusCode = (lastDisconnect?.error as Boom)?.output
                ?.statusCode;

            const shouldReconnect =
                statusCode !== DisconnectReason.loggedOut;

            console.log("[CONNECTION] Código:", statusCode);
            console.log("[CONNECTION] Erro:", lastDisconnect?.error);

            if (shouldReconnect) {
                if (!reconnectTimeout) {
                    console.log(
                        "[CONNECTION] Tentando reconectar em 3 segundos...",
                    );

                    reconnectTimeout = setTimeout(() => {
                        reconnectTimeout = undefined;
                        void connectWhatsApp();
                    }, 3000);
                }
            } else {
                console.log(
                    "[CONNECTION] Sessão encerrada. Será necessário autenticar novamente.",
                );
            }
        }
    });

    // RECEBIMENTO DE MENSAGENS
    sock.ev.on("messages.upsert", async (event) => {
        console.log(`\n[${logTime()}] [MESSAGES] Evento recebido!`);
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
                console.log("[MESSAGES] Evento ignorado: não é notify.");
                continue;
            }

            try {
                console.log("[MESSAGES] Encaminhando para handleMessages...");

                await handleMessages(sock, message);

                console.log("[MESSAGES] Processamento concluído.");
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
            `\n[${logTime()}] [PARTICIPANTS] Ação: ${update.action} | Grupo: ${update.id} | Participantes: ${update.participants.length}`,
        );

        try {
            await handleWelcome(sock, update);
        } catch (error) {
            console.error(
                `[${logTime()}] [WELCOME] Erro ao processar evento:`,
                error,
            );
        }

        try {
            await handleGoodbye(sock, update);
        } catch (error) {
            console.error(
                `[${logTime()}] [GOODBYE] Erro ao processar evento:`,
                error,
            );
        }
    });
    } finally {
        isConnecting = false;
    }
}
