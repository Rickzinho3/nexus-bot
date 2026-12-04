
import "dotenv/config";

import {
    createServer,
    type IncomingMessage,
    type ServerResponse,
} from "node:http";

const PORT = Number(process.env.PORT) || 8080;

function sendJSON(
    response: ServerResponse,
    statusCode: number,
    data: unknown,
): void {
    response.writeHead(statusCode, {
        "Content-Type": "application/json; charset=utf-8",
    });

    response.end(JSON.stringify(data));
}

function authenticateRequest(
    request: IncomingMessage,
): boolean {
    const token = process.env.API_SECRET_TOKEN;

    if (!token) {
        console.error("[API] API_SECRET_TOKEN não configurado.");
        return false;
    }

    const authorization = request.headers.authorization;

    return authorization === `Bearer ${token}`;
}

const server = createServer(
    async (request, response) => {
        if (request.method === "GET" && request.url === "/health") {
            return sendJSON(response, 200, {
                status: "online",
                service: "Nexus Bot API",
            });
        }

        if (!authenticateRequest(request)) {
            return sendJSON(response, 401, {
                error: "Não autorizado.",
            });
        }

        return sendJSON(response, 404, {
            error: "Endpoint não encontrado.",
        });
    },
);

export function startApiServer(): void {
    server.listen(PORT, "0.0.0.0", () => {
        console.log(`[API] Servidor HTTP iniciado na porta ${PORT}.`);
    });
}
