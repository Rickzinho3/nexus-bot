
import "dotenv/config";
import { Pool } from "pg";

const connectionString = process.env.NEXUS_DATABASE_URL;

if (!connectionString) {
    throw new Error(
        "NEXUS_DATABASE_URL não foi definida no arquivo .env."
    );
}

export const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
});

pool.on("error", (error) => {
    console.error("[DATABASE] Erro inesperado:", error);
});

export async function testDatabaseConnection(): Promise<void> {
    const result = await pool.query(
        "SELECT current_database() AS database, NOW() AS connected_at"
    );

    console.log("[DATABASE] Conexão estabelecida!");
    console.log("[DATABASE] Banco:", result.rows[0].database);
}
