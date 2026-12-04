
import "dotenv/config";

import { loadCommands } from "./commands/index.js";
import { testDatabaseConnection } from "./database/index.js";
import { startApiServer } from "./api/server.js";

async function main(): Promise<void> {
    console.log("================================");
    console.log("          NEXUS BOT");
    console.log("================================");

    await loadCommands();
    await testDatabaseConnection();

    startApiServer();

    console.log("[SYSTEM] Banco de dados conectado.");
    console.log("[SYSTEM] Comandos carregados.");
    console.log("[SYSTEM] Inicialização concluída.");
}

main().catch((error) => {
    console.error("[SYSTEM] Erro ao iniciar o Nexus Bot:", error);
    process.exit(1);
});
