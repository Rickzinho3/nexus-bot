
import "dotenv/config";

import {
    createServer,
    type IncomingMessage,
    type ServerResponse,
} from "node:http";

import { timingSafeEqual } from "node:crypto";

import {
    startSession,
    getSessionStatus,
    getSessionQR,
    getSessionQRValue,
    getSessionPairingCode,
    getSessionProfilePicture,
    stopSession,
} from "../connection/session-manager.js";

import {
    updateWhatsAppPhoneNumber,
} from "../database/whatsapp-sessions.js";

const PORT = Number(process.env.PORT) || 8080;
const MAX_BODY_SIZE = 16 * 1024;
const MAX_REQUESTS_PER_WINDOW = 60;
const RATE_LIMIT_WINDOW_MS = 60_000;

interface RateLimitState {
    count: number;
    resetAt: number;
}

const rateLimits = new Map<string, RateLimitState>();

function sendJSON(
    response: ServerResponse,
    statusCode: number,
    data: unknown,
): void {
    response.writeHead(statusCode, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
    });

    response.end(JSON.stringify(data));
}

function authenticateRequest(
    request: IncomingMessage,
): boolean {
    const secret = process.env.API_SECRET_TOKEN?.trim();
    const authorization = request.headers.authorization;

    if (
        !secret ||
        secret.length > 4096 ||
        /[\r\n]/.test(secret) ||
        typeof authorization !== "string" ||
        authorization.length > 4096
    ) {
        return false;
    }

    const expected = Buffer.from(`Bearer ${secret}`);
    const received = Buffer.from(authorization);

    if (expected.length !== received.length) {
        return false;
    }

    return timingSafeEqual(expected, received);
}

function getUserId(
    request: IncomingMessage,
): string | null {
    const userId = request.headers["x-nexus-user-id"];

    if (typeof userId !== "string" || !userId.trim()) {
        return null;
    }

    const normalizedUserId = userId.trim();

    if (!/^[A-Za-z0-9._-]{1,128}$/.test(normalizedUserId)) {
        return null;
    }

    return normalizedUserId;
}

function getClientAddress(request: IncomingMessage): string {
    return request.socket.remoteAddress ?? "unknown";
}

function isRateLimited(request: IncomingMessage): boolean {
    const now = Date.now();
    const key = getClientAddress(request);
    const current = rateLimits.get(key);

    if (!current || current.resetAt <= now) {
        rateLimits.set(key, {
            count: 1,
            resetAt: now + RATE_LIMIT_WINDOW_MS,
        });
        return false;
    }

    current.count += 1;

    if (rateLimits.size > 1_000) {
        for (const [address, state] of rateLimits) {
            if (state.resetAt <= now) rateLimits.delete(address);
        }
    }

    return current.count > MAX_REQUESTS_PER_WINDOW;
}

async function readJSONBody(
    request: IncomingMessage,
): Promise<Record<string, unknown>> {
    const contentLength = Number(request.headers["content-length"] ?? 0);

    if (!Number.isFinite(contentLength) || contentLength > MAX_BODY_SIZE) {
        throw new Error("Corpo da requisição muito grande.");
    }

    const contentType = request.headers["content-type"];

    if (
        typeof contentType !== "string" ||
        !contentType.toLowerCase().startsWith("application/json")
    ) {
        throw new Error("Content-Type inválido.");
    }

    const chunks: Buffer[] = [];
    let totalSize = 0;

    for await (const chunk of request) {
        const buffer = Buffer.from(chunk);

        totalSize += buffer.length;

        if (totalSize > MAX_BODY_SIZE) {
            throw new Error("Corpo da requisição muito grande.");
        }

        chunks.push(buffer);
    }

    const rawBody = Buffer.concat(chunks).toString("utf8");

    if (!rawBody.trim()) {
        throw new Error("Corpo da requisição vazio.");
    }

    const parsed: unknown = JSON.parse(rawBody);

    if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
    ) {
        throw new Error("Corpo JSON inválido.");
    }

    return parsed as Record<string, unknown>;
}

const server = createServer(async (request, response) => {
    const url = new URL(
        request.url ?? "/",
        "http://localhost",
    );

    const method = request.method ?? "GET";
    const path = url.pathname;

    // Verificação pública de disponibilidade.
    if (method === "GET" && path === "/health") {
        return sendJSON(response, 200, {
            status: "online",
            service: "Nexus Bot API",
        });
    }

    if (isRateLimited(request)) {
        response.setHeader("Retry-After", "60");
        return sendJSON(response, 429, {
            error: "Muitas requisições. Tente novamente mais tarde.",
        });
    }

    // Autenticação server-to-server.
    if (!authenticateRequest(request)) {
        return sendJSON(response, 401, {
            error: "Não autorizado.",
        });
    }

    const userId = getUserId(request);

    if (!userId) {
        return sendJSON(response, 400, {
            error: "Identificação do usuário ausente ou inválida.",
        });
    }

    try {
        // Iniciar conexão WhatsApp.
        if (method === "POST" && path === "/sessions/connect") {
            const body = await readJSONBody(request);
            const phoneNumber = body.phoneNumber;

            if (
                typeof phoneNumber !== "string" ||
                !/^\+[1-9]\d{7,14}$/.test(phoneNumber)
            ) {
                return sendJSON(response, 400, {
                    error: "Número de telefone inválido. Use o formato internacional, por exemplo +5511999999999.",
                });
            }

            await updateWhatsAppPhoneNumber(
                userId,
                phoneNumber,
            );

            const connectionMethod = body.method ?? "qr";

            if (connectionMethod !== "qr" && connectionMethod !== "code") {
                return sendJSON(response, 400, {
                    error: 'Método inválido. Use "qr" ou "code".',
                });
            }

            await startSession(userId, { method: connectionMethod, phoneNumber });

            return sendJSON(response, 202, {
                status: "requesting",
                message: "Solicitação de conexão iniciada.",
            });
        }

        // Consultar estado da sessão.
        if (method === "GET" && path === "/sessions/status") {
            const session = await getSessionStatus(userId);

            return sendJSON(response, 200, session);
        }

        // // Obter QR Code.
        // if (method === "GET" && path === "/sessions/qr") {
        //     const qrImage = getSessionQR(userId);

        //     return sendJSON(response, 200, {
        //         qrImage,
        //     });
        // }

        // Obter QR Code.
        if (method === "GET" && path === "/sessions/qr") {
            const qrImage = getSessionQR(userId);
            const qrValue = getSessionQRValue(userId);

            if (!qrImage || !qrValue) {
                return sendJSON(response, 404, {
                    error: "QR Code ainda não está disponível.",
                });
            }

            return sendJSON(response, 200, {
                qrImage,
                qrValue,
            });
        }

        // Obter código de conexão (alternativa ao QR Code).
        if (method === "GET" && path === "/sessions/pairing-code") {
            const pairing = getSessionPairingCode(userId);

            if (!pairing) {
                return sendJSON(response, 404, {
                    error: "Código de conexão ainda não está disponível.",
                });
            }

            return sendJSON(response, 200, {
                pairingCode: pairing.code,
                expiresAt: pairing.expiresAt,
            });
        }

        // Foto de perfil da conta conectada.
        if (method === "GET" && path === "/sessions/profile-picture") {
            const picture = await getSessionProfilePicture(userId);

            if (!picture) {
                return sendJSON(response, 404, {
                    error: "Foto de perfil indisponível.",
                });
            }

            return sendJSON(response, 200, picture);
        }

        // Desconectar WhatsApp.
        if (method === "POST" && path === "/sessions/disconnect") {
            await stopSession(userId);

            return sendJSON(response, 200, {
                status: "disconnected",
                message: "WhatsApp desconectado.",
            });
        }

        return sendJSON(response, 404, {
            error: "Endpoint não encontrado.",
        });


    } catch (error) {
        console.error("[API] Erro na requisição:", error);

        const errorMessage =
            error instanceof Error ? error.message : "";

        if (
            error instanceof SyntaxError ||
            errorMessage === "Corpo da requisição muito grande." ||
            errorMessage === "Corpo da requisição vazio." ||
            errorMessage === "Corpo JSON inválido." ||
            errorMessage === "Content-Type inválido."
        ) {
            return sendJSON(response, 400, {
                error: "Requisição inválida.",
            });
        }

        return sendJSON(response, 500, {
            error: "Erro interno do servidor.",
        });
    }
});

export function startApiServer(): void {
    server.listen(PORT, "0.0.0.0", () => {
        console.log(`[API] Servidor HTTP iniciado na porta ${PORT}.`);
    });
}
