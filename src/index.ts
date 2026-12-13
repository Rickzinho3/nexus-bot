import "dotenv/config";

import { loadCommands } from "./commands/index.js";
import { testDatabaseConnection } from "./database/index.js";
import { startApiServer } from "./api/server.js";
import { restoreExistingSessions } from "./connection/session-manager.js";
import { getConnectedUserIds } from "./connection/whatsapp.js";
import { touchBotHeartbeat } from "./database/status.js";

async function main(): Promise<void> {
    console.log("================================");
    console.log("          NEXUS BOT");
    console.log("================================");

    await loadCommands();
    await testDatabaseConnection();

    console.log("[SYSTEM] Banco de dados conectado.");
    console.log("[SYSTEM] Comandos carregados.");

    await restoreExistingSessions();

    startApiServer();

    // Heartbeat de 60s: renova last_seen de quem está conectado. Se o
    // processo for pausado/morto, o last_seen congela e o painel detecta
    // o off-line e avisa por push (o bot não avisa a própria morte).
    const heartbeat = setInterval(() => {
        for (const userId of getConnectedUserIds()) {
            void touchBotHeartbeat(userId).catch(() => {});
        }
    }, 60_000);
    heartbeat.unref();

    console.log("[SYSTEM] Inicialização concluída.");
}

main().catch((error) => {
    console.error("[SYSTEM] Erro ao iniciar o Nexus Bot:", error);
    process.exit(1);
});
