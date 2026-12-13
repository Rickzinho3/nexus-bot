import { pool } from "./index.js";

/**
 * Automações: respostas automáticas por palavra-chave, configuradas no
 * painel/app (tabela automation_rules, mesmo banco). O bot lê as regras
 * ativas do dono com cache curto em memória (30s) para não consultar o
 * banco a cada mensagem — regra nova/alterada vale em até 30s.
 *
 * A tabela também está em migrations/004_automation_rules.sql; aqui ela é
 * criada de forma idempotente na primeira consulta, como em marriages.ts.
 */

export type AutomationMatchMode = "contains" | "starts_with" | "exact";

export interface AutomationRule {
    id: string;
    trigger: string;
    matchMode: AutomationMatchMode;
    response: string;
    quoteReply: boolean;
    scope: "all" | "selected";
    groupJids: string[];
    cooldownSeconds: number;
    ignoreAdmins: boolean;
}

let tableReady: Promise<void> | null = null;

async function ensureAutomationsTable(): Promise<void> {
    if (!tableReady) {
        tableReady = pool
            .query(
                `CREATE TABLE IF NOT EXISTS automation_rules (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    user_id TEXT NOT NULL REFERENCES public."user" (id) ON DELETE CASCADE,
                    trigger TEXT NOT NULL,
                    match_mode TEXT NOT NULL DEFAULT 'contains'
                        CHECK (match_mode IN ('contains', 'starts_with', 'exact')),
                    response TEXT NOT NULL,
                    quote_reply BOOLEAN NOT NULL DEFAULT TRUE,
                    scope TEXT NOT NULL DEFAULT 'all'
                        CHECK (scope IN ('all', 'selected')),
                    group_jids JSONB NOT NULL DEFAULT '[]'::jsonb,
                    cooldown_seconds INTEGER NOT NULL DEFAULT 60
                        CHECK (cooldown_seconds BETWEEN 0 AND 86400),
                    ignore_admins BOOLEAN NOT NULL DEFAULT FALSE,
                    enabled BOOLEAN NOT NULL DEFAULT TRUE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )`,
            )
            .then(() => undefined)
            .catch((error) => {
                tableReady = null;
                throw error;
            });
    }
    await tableReady;
}

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { at: number; rules: AutomationRule[] }>();

export async function getActiveAutomationRules(
    userId: string,
): Promise<AutomationRule[]> {
    const cached = cache.get(userId);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.rules;

    await ensureAutomationsTable();
    const result = await pool.query<{
        id: string;
        trigger: string;
        match_mode: AutomationMatchMode;
        response: string;
        quote_reply: boolean;
        scope: "all" | "selected";
        group_jids: string[];
        cooldown_seconds: number;
        ignore_admins: boolean;
    }>(
        `SELECT id, trigger, match_mode, response, quote_reply, scope,
                group_jids, cooldown_seconds, ignore_admins
           FROM automation_rules
          WHERE user_id = $1 AND enabled = TRUE
          ORDER BY created_at ASC
          LIMIT 100`,
        [userId],
    );
    const rules = result.rows.map((row) => ({
        id: row.id,
        trigger: row.trigger,
        matchMode: row.match_mode,
        response: row.response,
        quoteReply: row.quote_reply,
        scope: row.scope,
        groupJids: Array.isArray(row.group_jids) ? row.group_jids : [],
        cooldownSeconds: row.cooldown_seconds,
        ignoreAdmins: row.ignore_admins,
    }));
    cache.set(userId, { at: Date.now(), rules });
    return rules;
}

/** Normaliza para comparação: minúsculas, sem acentos, espaços únicos. */
export function normalizeAutomationText(text: string): string {
    return text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

export function automationMatches(
    rule: Pick<AutomationRule, "trigger" | "matchMode">,
    text: string,
): boolean {
    const trigger = normalizeAutomationText(rule.trigger);
    if (!trigger) return false;
    const normalized = normalizeAutomationText(text);
    if (rule.matchMode === "exact") return normalized === trigger;
    if (rule.matchMode === "starts_with") {
        return (
            normalized === trigger ||
            normalized.startsWith(`${trigger} `) ||
            normalized.startsWith(`${trigger},`) ||
            normalized.startsWith(`${trigger}!`) ||
            normalized.startsWith(`${trigger}?`)
        );
    }
    // contains: palavra/frase inteira, não pedaço de outra palavra.
    const escaped = trigger.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(normalized);
}
