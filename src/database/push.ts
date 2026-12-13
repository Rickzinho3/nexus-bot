import { pool } from "./index.js";

/**
 * Notificações push (Expo): tabelas compartilhadas com o painel/app, que
 * cadastra os tokens e as preferências do dono. O bot só lê
 * push_tokens/notification_preferences e registra os envios em push_events
 * (dedupe + limite de moderação por hora).
 *
 * As tabelas são criadas de forma idempotente na primeira consulta, no
 * mesmo padrão de automations.ts — o painel também as cria; quem chegar
 * primeiro cria, o outro encontra tudo pronto (CREATE IF NOT EXISTS).
 */

export type PushModule =
    | "app_update"
    | "whatsapp_connection"
    | "moderation"
    | "changelog"
    | "automations"
    | "member_removed"
    | "bot_status"
    | "daily_summary";

export interface PushPreferences {
    enabled: boolean;
    app_update: boolean;
    whatsapp_connection: boolean;
    moderation: boolean;
    changelog: boolean;
    automations: boolean;
    member_removed: boolean;
    bot_status: boolean;
    daily_summary: boolean;
    moderation_hourly_limit: number;
}

export interface PushTarget {
    preferences: PushPreferences | null;
    tokens: string[];
}

let tablesReady: Promise<void> | null = null;

async function ensurePushTables(): Promise<void> {
    if (!tablesReady) {
        tablesReady = (async () => {
            await pool.query(
                `CREATE TABLE IF NOT EXISTS push_tokens (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
                    token TEXT NOT NULL UNIQUE,
                    platform TEXT,
                    app_version TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`,
            );
            await pool.query(
                `CREATE TABLE IF NOT EXISTS notification_preferences (
                    user_id TEXT PRIMARY KEY REFERENCES public."user" (id) ON DELETE CASCADE,
                    enabled BOOLEAN NOT NULL DEFAULT FALSE,
                    app_update BOOLEAN NOT NULL DEFAULT TRUE,
                    whatsapp_connection BOOLEAN NOT NULL DEFAULT TRUE,
                    moderation BOOLEAN NOT NULL DEFAULT TRUE,
                    changelog BOOLEAN NOT NULL DEFAULT TRUE,
                    automations BOOLEAN NOT NULL DEFAULT TRUE,
                    member_removed BOOLEAN NOT NULL DEFAULT TRUE,
                    bot_status BOOLEAN NOT NULL DEFAULT TRUE,
                    daily_summary BOOLEAN NOT NULL DEFAULT FALSE,
                    moderation_hourly_limit INTEGER NOT NULL DEFAULT 10
                        CHECK (moderation_hourly_limit >= 0),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`,
            );
            await pool.query(
                `CREATE TABLE IF NOT EXISTS push_events (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
                    module TEXT NOT NULL,
                    dedupe_key TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    UNIQUE (user_id, module, dedupe_key)
                )`,
            );
            await pool.query(
                `CREATE INDEX IF NOT EXISTS push_events_user_module_created_idx
                    ON push_events (user_id, module, created_at DESC)`,
            );
            // Limpeza oportunista (1x por processo): dedupe/limite só olham
            // janelas curtas, então eventos antigos não precisam ficar.
            await pool.query(
                `DELETE FROM push_events
                  WHERE created_at < NOW() - INTERVAL '30 days'`,
            );
        })().catch((error) => {
            tablesReady = null;
            throw error;
        });
    }
    await tablesReady;
}

/** Preferências + tokens do dono. Sem linha de preferências = desligado. */
export async function getPushTarget(userId: string): Promise<PushTarget> {
    await ensurePushTables();

    const [preferencesResult, tokensResult] = await Promise.all([
        pool.query<PushPreferences>(
            `SELECT enabled, app_update, whatsapp_connection, moderation,
                    changelog, automations, member_removed, bot_status,
                    daily_summary, moderation_hourly_limit
               FROM notification_preferences
              WHERE user_id = $1
              LIMIT 1`,
            [userId],
        ),
        pool.query<{ token: string }>(
            `SELECT token
               FROM push_tokens
              WHERE user_id = $1
              ORDER BY updated_at DESC
              LIMIT 20`,
            [userId],
        ),
    ]);

    return {
        preferences: preferencesResult.rows[0] ?? null,
        tokens: tokensResult.rows.map((row) => row.token).filter(Boolean),
    };
}

/**
 * Registra o evento e diz se ele é novo. Retorna false quando a mesma
 * dedupe_key já foi enviada para esse usuário/módulo (não enviar de novo).
 */
export async function claimPushEvent(
    userId: string,
    module: PushModule,
    dedupeKey: string,
): Promise<boolean> {
    await ensurePushTables();
    const result = await pool.query(
        `INSERT INTO push_events (user_id, module, dedupe_key)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, module, dedupe_key) DO NOTHING
         RETURNING id`,
        [userId, module, dedupeKey],
    );
    return result.rows.length > 0;
}

/** Quantos pushes do módulo foram registrados na última hora. */
export async function countPushEventsLastHour(
    userId: string,
    module: PushModule,
): Promise<number> {
    await ensurePushTables();
    const result = await pool.query<{ total: number }>(
        `SELECT COUNT(*)::INTEGER AS total
           FROM push_events
          WHERE user_id = $1
            AND module = $2
            AND created_at >= NOW() - INTERVAL '1 hour'`,
        [userId, module],
    );
    return result.rows[0]?.total ?? 0;
}

/** Remove tokens que a Expo marcou como DeviceNotRegistered. */
export async function deletePushTokens(tokens: string[]): Promise<void> {
    if (tokens.length === 0) return;
    await ensurePushTables();
    await pool.query(`DELETE FROM push_tokens WHERE token = ANY($1::text[])`, [
        tokens,
    ]);
}

/** Nome do grupo já sincronizado no banco (sem chamar a API do WhatsApp). */
export async function getPushGroupName(
    userId: string,
    groupJid: string,
): Promise<string | null> {
    const result = await pool.query<{ name: string }>(
        `SELECT name
           FROM groups
          WHERE user_id = $1 AND group_jid = $2
          LIMIT 1`,
        [userId, groupJid],
    );
    const name = result.rows[0]?.name?.trim();
    return name ? name : null;
}
