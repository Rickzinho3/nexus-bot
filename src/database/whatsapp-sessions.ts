
import { pool } from "./index.js";
import {
    encryptData,
    decryptData,
} from "../security/encryption.js";

export type WhatsAppSessionStatus =
    | "disconnected"
    | "requesting"
    | "waiting_qr"
    | "connecting"
    | "connected"
    | "expired"
    | "error";

export interface WhatsAppSession {
    id: string;
    user_id: string;
    phone_number: string | null;
    status: WhatsAppSessionStatus;
    last_connected_at: Date | null;
    created_at: Date;
    updated_at: Date;
}

/**
 * Valida o identificador do usuário.
 */
function validateUserId(userId: string): void {
    if (!userId || typeof userId !== "string" || !userId.trim()) {
        throw new Error("[SESSIONS] userId inválido.");
    }
}

/**
 * Cria uma sessão para o usuário ou recupera a existente.
 */
export async function getOrCreateWhatsAppSession(
    userId: string
): Promise<WhatsAppSession> {
    validateUserId(userId);

    const result = await pool.query<WhatsAppSession>(
        `
        INSERT INTO whatsapp_sessions (user_id)
        VALUES ($1)
        ON CONFLICT (user_id)
        DO UPDATE SET updated_at = NOW()
        RETURNING *
        `,
        [userId]
    );

    return result.rows[0];
}

/**
 * Busca a sessão de um usuário.
 */
export async function getWhatsAppSession(
    userId: string
): Promise<WhatsAppSession | null> {
    validateUserId(userId);

    const result = await pool.query<WhatsAppSession>(
        `
        SELECT *
        FROM whatsapp_sessions
        WHERE user_id = $1
        LIMIT 1
        `,
        [userId]
    );

    return result.rows[0] ?? null;
}

/**
 * Atualiza o status da sessão.
 */
export async function updateWhatsAppSessionStatus(
    userId: string,
    status: WhatsAppSessionStatus
): Promise<void> {
    validateUserId(userId);

    const session = await getOrCreateWhatsAppSession(userId);

    await pool.query(
        `
        UPDATE whatsapp_sessions
        SET
            status = $2,
            last_connected_at = CASE
                WHEN $2 = 'connected' THEN NOW()
                ELSE last_connected_at
            END,
            updated_at = NOW()
        WHERE id = $1
        `,
        [session.id, status]
    );
}

/**
 * Atualiza o número de telefone associado à sessão, sempre no formato internacional.
 * O valor é normalizado antes de gravar.
 */
export async function updateWhatsAppPhoneNumber(
    userId: string,
    phoneNumber: string | null
): Promise<void> {
    validateUserId(userId);

    // Normaliza para o formato internacional; null continua null.
    const digits = phoneNumber?.replace(/[^0-9]/g, "") ?? "";
    const normalizedPhoneNumber = phoneNumber === null ? null : /^[1-9][0-9]{7,14}$/.test(digits) ? "+" + digits : phoneNumber;

    const session = await getOrCreateWhatsAppSession(userId);

    await pool.query(
        `
        UPDATE whatsapp_sessions
        SET
            phone_number = $2,
            updated_at = NOW()
        WHERE id = $1
        `,
        [session.id, normalizedPhoneNumber]
    );
}

/**
 * Salva os dados de autenticação criptografados.
 */
export async function saveWhatsAppAuthState(
    userId: string,
    authState: string
): Promise<void> {
    validateUserId(userId);

    if (typeof authState !== "string" || !authState) {
        throw new Error("[SESSIONS] Estado de autenticação inválido.");
    }

    const session = await getOrCreateWhatsAppSession(userId);
    const encryptedData = encryptData(authState);

    await pool.query(
        `
        INSERT INTO whatsapp_auth_state (
            session_id,
            encrypted_data,
            updated_at
        )
        VALUES ($1, $2, NOW())
        ON CONFLICT (session_id)
        DO UPDATE SET
            encrypted_data = EXCLUDED.encrypted_data,
            updated_at = NOW()
        `,
        [session.id, encryptedData]
    );
}

/**
 * Recupera e descriptografa os dados de autenticação.
 */
export async function getWhatsAppAuthState(
    userId: string
): Promise<string | null> {
    validateUserId(userId);

    const result = await pool.query<{ encrypted_data: string }>(
        `
        SELECT auth.encrypted_data
        FROM whatsapp_auth_state auth
        INNER JOIN whatsapp_sessions session
            ON session.id = auth.session_id
        WHERE session.user_id = $1
        LIMIT 1
        `,
        [userId]
    );

    const encryptedData = result.rows[0]?.encrypted_data;

    if (!encryptedData) {
        return null;
    }

    return decryptData(encryptedData);
}

/**
 * Remove somente os dados de autenticação.
 * A sessão permanece cadastrada no banco.
 */
export async function deleteWhatsAppAuthState(
    userId: string
): Promise<void> {
    validateUserId(userId);

    await pool.query(
        `
        DELETE FROM whatsapp_auth_state
        WHERE session_id = (
            SELECT id
            FROM whatsapp_sessions
            WHERE user_id = $1
        )
        `,
        [userId]
    );
}

/**
 * Desconecta a sessão e remove suas credenciais.
 */
export async function resetWhatsAppSession(
    userId: string
): Promise<void> {
    validateUserId(userId);

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        await client.query(
            `
            DELETE FROM whatsapp_auth_state
            WHERE session_id = (
                SELECT id
                FROM whatsapp_sessions
                WHERE user_id = $1
            )
            `,
            [userId]
        );

        await client.query(
            `
            UPDATE whatsapp_sessions
            SET
                status = 'disconnected',
                phone_number = NULL,
                updated_at = NOW()
            WHERE user_id = $1
            `,
            [userId]
        );

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

/**
 * Busca todas as sessões que estavam conectadas
 * e possuem credenciais salvas para recuperação.
 */
export async function getWhatsAppSessionsToRestore(): Promise<string[]> {
    const result = await pool.query<{ user_id: string }>(
        `
        SELECT session.user_id
        FROM whatsapp_sessions session
        INNER JOIN whatsapp_auth_state auth
            ON auth.session_id = session.id
        WHERE session.status IN ('connected', 'connecting', 'waiting_qr', 'error')
        ORDER BY session.updated_at ASC
        `
    );

    return result.rows.map((row) => row.user_id);
}
