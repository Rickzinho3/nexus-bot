import "dotenv/config";

if (process.env.OWNER) {
    console.warn("[aviso] A variável OWNER não é mais usada. Use ADMIN_NUMBER.");
}
if (!process.env.ADMIN_NUMBER && !process.env.ADMIN_NUMBERS) {
    console.warn("[aviso] ADMIN_NUMBER não configurado: nenhum número será reconhecido como dono.");
}

import { loadCommands } from "./commands/index.js";
import { testDatabaseConnection } from "./database/index.js";
import { startApiServer } from "./api/server.js";
import { restoreExistingSessions } from "./connection/session-manager.js";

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

    console.log("[SYSTEM] Inicialização concluída.");
}

main().catch((error) => {
    console.error("[SYSTEM] Erro ao iniciar o Nexus Bot:", error);
    process.exit(1);
});
