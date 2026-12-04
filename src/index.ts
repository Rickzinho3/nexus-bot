import "dotenv/config";

import { connectWhatsApp } from "./connection/whatsapp.js";
import { loadCommands } from "./commands/index.js";

// DATBASE
import { testDatabaseConnection } from "./database/index.js";
import { getDashboardGroups } from "./database/groups.js";

async function main() {
    console.log("================================");
    console.log("          NEXUS BOT");
    console.log("================================");

    await loadCommands();
    await testDatabaseConnection();

    const groups = await getDashboardGroups();

    console.log("[DATABASE] Grupos encontrados:");

    for (const group of groups) {
        console.log(`- ${group.name} (${group.groupJid})`);
    }

    await connectWhatsApp();
}

main().catch((error) => {
    console.error("Erro ao iniciar o bot:", error);
    process.exit(1);
});
