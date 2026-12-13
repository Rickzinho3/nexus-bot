// Comando de administração: mostra os compromissos do Google Calendar conectado.
import type { Command } from "../types.js";
import { pool } from "../../database/index.js";
import { getCommandPrefix } from "../../database/settings.js";

/**
 * Agenda: compromissos do Google Agenda do dono da sessão.
 *
 * A conexão é feita no painel/app (Integrações), que grava o refresh
 * token na tabela `integrations` (mesmo banco compartilhado). Aqui o
 * bot só lê a linha do userId do contexto, troca o refresh token por um
 * access token temporário e consulta todos os calendários visíveis da
 * conta (calendarList), mesclando os eventos. Tokens
 * nunca são exibidos nem registrados em log.
 *
 * Requer GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no ambiente do bot
 * (os mesmos valores configurados no painel).
 */

const DEFAULT_TIMEZONE = "America/Sao_Paulo";
const FETCH_TIMEOUT_MS = 10_000;
const DISPLAY_LIMIT = 30;

type Period = "hoje" | "amanha" | "semana";

interface CalendarEventTime {
    date?: string;
    dateTime?: string;
}

interface CalendarEvent {
    id?: string;
    summary?: string;
    location?: string;
    status?: string;
    start?: CalendarEventTime;
    end?: CalendarEventTime;
}

let tableReady: Promise<void> | null = null;

async function ensureIntegrationsTable(): Promise<void> {
    if (!tableReady) {
        tableReady = pool
            .query(
                `CREATE TABLE IF NOT EXISTS integrations (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    user_id TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    account_email TEXT,
                    refresh_token TEXT,
                    permissions JSONB,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    UNIQUE (user_id, provider)
                )`,
            )
            .then(() =>
                pool.query(
                    `ALTER TABLE integrations ADD COLUMN IF NOT EXISTS permissions JSONB`,
                ),
            )
            .then(() => undefined)
            .catch((error) => {
                tableReady = null;
                throw error;
            });
    }
    await tableReady;
}

interface ReadPermissions {
    sharing: boolean;
    calendars: boolean;
    events: boolean;
    availability: boolean;
}

function normalizePermissions(value: unknown): ReadPermissions {
    const raw =
        value && typeof value === "object"
            ? (value as Record<string, unknown>)
            : {};
    return {
        sharing: raw.sharing !== false,
        calendars: raw.calendars !== false,
        events: raw.events !== false,
        availability: raw.availability !== false,
    };
}

async function getIntegration(
    userId: string,
): Promise<{ refreshToken: string; permissions: ReadPermissions } | null> {
    await ensureIntegrationsTable();
    const result = await pool.query<{
        refresh_token: string | null;
        permissions: unknown;
    }>(
        `SELECT refresh_token, permissions
           FROM integrations
          WHERE user_id = $1 AND provider = 'google_calendar'
          LIMIT 1`,
        [userId],
    );
    const token = result.rows[0]?.refresh_token;
    if (typeof token !== "string" || token.trim().length === 0) return null;
    return {
        refreshToken: token,
        permissions: normalizePermissions(result.rows[0]?.permissions),
    };
}

function isValidTimezone(timezone: string): boolean {
    try {
        new Intl.DateTimeFormat("pt-BR", { timeZone: timezone });
        return true;
    } catch {
        return false;
    }
}

async function getUserTimezone(userId: string): Promise<string> {
    try {
        const result = await pool.query<{ timezone: string | null }>(
            `SELECT timezone
               FROM global_settings
              WHERE user_id = $1
              LIMIT 1`,
            [userId],
        );
        const timezone = result.rows[0]?.timezone;
        if (
            typeof timezone === "string" &&
            timezone.trim().length > 0 &&
            isValidTimezone(timezone.trim())
        ) {
            return timezone.trim();
        }
    } catch (error) {
        console.error(
            "[AGENDA] Erro ao buscar fuso horário:",
            error instanceof Error ? error.message : "erro desconhecido",
        );
    }
    return DEFAULT_TIMEZONE;
}

async function safePrefix(userId: string): Promise<string> {
    try {
        return await getCommandPrefix(userId);
    } catch {
        return ".";
    }
}

function normalizeArg(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

function parsePeriod(args: string[]): Period | null {
    if (args.length === 0) return "hoje";
    if (args.length > 1) return null;
    const arg = normalizeArg(args[0]);
    if (arg === "hoje") return "hoje";
    if (arg === "amanha") return "amanha";
    if (arg === "semana") return "semana";
    return null;
}

interface ZonedParts {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
}

function zonedParts(date: Date, timezone: string): ZonedParts {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
    }).formatToParts(date);
    const values: Record<string, number> = {};
    for (const part of parts) {
        if (part.type !== "literal") values[part.type] = Number(part.value);
    }
    return {
        year: values.year,
        month: values.month,
        day: values.day,
        hour: values.hour % 24,
        minute: values.minute,
        second: values.second,
    };
}

function pad(value: number): string {
    return String(value).padStart(2, "0");
}

function dateKey(year: number, month: number, day: number): string {
    return `${year}-${pad(month)}-${pad(day)}`;
}

function todayKey(timezone: string): string {
    const parts = zonedParts(new Date(), timezone);
    return dateKey(parts.year, parts.month, parts.day);
}

function addDays(key: string, days: number): string {
    const [year, month, day] = key.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day + days));
    return dateKey(
        date.getUTCFullYear(),
        date.getUTCMonth() + 1,
        date.getUTCDate(),
    );
}

/** Deslocamento do fuso em relação ao UTC no instante dado, em ms. */
function timezoneOffsetMs(date: Date, timezone: string): number {
    const parts = zonedParts(date, timezone);
    const asUtc = Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hour,
        parts.minute,
        parts.second,
    );
    return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Instante UTC da meia-noite local (no fuso) do dia informado. */
function zonedMidnight(key: string, timezone: string): Date {
    const [year, month, day] = key.split("-").map(Number);
    const guess = Date.UTC(year, month - 1, day);
    let utc = guess - timezoneOffsetMs(new Date(guess), timezone);
    // Segunda passada cobre viradas de horário de verão perto da meia-noite.
    utc = guess - timezoneOffsetMs(new Date(utc), timezone);
    return new Date(utc);
}

function formatDayLabel(key: string): string {
    const [year, month, day] = key.split("-").map(Number);
    const weekday = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "UTC",
        weekday: "long",
    }).format(new Date(Date.UTC(year, month - 1, day, 12)));
    const capitalized = weekday.charAt(0).toUpperCase() + weekday.slice(1);
    return `${capitalized}, ${pad(day)}/${pad(month)}/${year}`;
}

function formatShortDate(key: string): string {
    const [, month, day] = key.split("-").map(Number);
    return `${pad(day)}/${pad(month)}`;
}

function formatTime(isoDateTime: string, timezone: string): string {
    return new Intl.DateTimeFormat("pt-BR", {
        timeZone: timezone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
    }).format(new Date(isoDateTime));
}

function eventDayKey(
    event: CalendarEvent,
    timezone: string,
    fallback: string,
): string {
    if (event.start?.date) return event.start.date;
    if (event.start?.dateTime) {
        const parts = zonedParts(new Date(event.start.dateTime), timezone);
        return dateKey(parts.year, parts.month, parts.day);
    }
    return fallback;
}

function cleanText(value: string | undefined, maxLength: number): string {
    const cleaned = (value ?? "")
        .replace(/\s+/g, " ")
        .replace(/[*_~`]/g, "")
        .trim();
    return cleaned.length > maxLength
        ? `${cleaned.slice(0, maxLength - 1).trimEnd()}…`
        : cleaned;
}

function formatEventLine(event: CalendarEvent, timezone: string, showAvailability = true): string {
    const title = cleanText(event.summary, 120) || "(sem título)";
    const location = cleanText(event.location, 80);
    const locationSuffix = location ? ` (📍 ${location})` : "";

    if (event.start?.date) {
        // Dia inteiro: end.date é exclusivo no Google Agenda.
        let untilSuffix = "";
        if (event.end?.date) {
            const lastDay = addDays(event.end.date, -1);
            if (lastDay > event.start.date) {
                untilSuffix = ` (até ${formatShortDate(lastDay)})`;
            }
        }
        return `• Dia inteiro — ${title}${untilSuffix}${locationSuffix}`;
    }

    if (event.start?.dateTime) {
        if (!showAvailability) return `• ${title}${locationSuffix}`;
        const startTime = formatTime(event.start.dateTime, timezone);
        if (!event.end?.dateTime) {
            return `• ${startTime} ${title}${locationSuffix}`;
        }
        const endTime = formatTime(event.end.dateTime, timezone);
        const startParts = zonedParts(
            new Date(event.start.dateTime),
            timezone,
        );
        const endParts = zonedParts(new Date(event.end.dateTime), timezone);
        const startKey = dateKey(
            startParts.year,
            startParts.month,
            startParts.day,
        );
        const endKey = dateKey(endParts.year, endParts.month, endParts.day);
        const endLabel =
            endKey === startKey
                ? endTime
                : `${formatShortDate(endKey)} ${endTime}`;
        return `• ${startTime}–${endLabel} ${title}${locationSuffix}`;
    }

    return `• ${title}${locationSuffix}`;
}

interface FetchJsonResult {
    ok: boolean;
    status: number;
    data: Record<string, unknown> | null;
}

async function fetchJson(
    url: string,
    init: RequestInit,
): Promise<FetchJsonResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
        const response = await fetch(url, {
            ...init,
            signal: controller.signal,
        });
        const data = (await response
            .json()
            .catch(() => null)) as Record<string, unknown> | null;
        return { ok: response.ok, status: response.status, data };
    } finally {
        clearTimeout(timer);
    }
}


interface CalendarListEntry {
    id?: string;
    selected?: boolean;
    primary?: boolean;
    accessRole?: string;
}

/** IDs dos calendários visíveis da conta (primário sempre incluído). */
async function listVisibleCalendarIds(
    accessToken: string,
    permissions: ReadPermissions,
): Promise<string[]> {
    if (!permissions.calendars) return ["primary"];
    const result = await fetchJson(
        "https://www.googleapis.com/calendar/v3/users/me/calendarList" +
            "?minAccessRole=reader&maxResults=50",
        {
            method: "GET",
            headers: { Authorization: `Bearer ${accessToken}` },
        },
    );
    if (!result.ok) return ["primary"];
    const rawItems = result.data?.items;
    const items = Array.isArray(rawItems)
        ? (rawItems as CalendarListEntry[])
        : [];
    const ids = items
        .filter(
            (entry) =>
                typeof entry.id === "string" &&
                entry.id.length > 0 &&
                (entry.primary === true || entry.selected !== false) &&
                (permissions.sharing ||
                    entry.primary === true ||
                    entry.accessRole === "owner"),
        )
        .map((entry) => entry.id as string);
    return ids.length > 0 ? [...new Set(ids)].slice(0, 20) : ["primary"];
}

function eventSortKey(event: CalendarEvent): string {
    if (event.start?.dateTime) return event.start.dateTime;
    if (event.start?.date) return `${event.start.date}T00:00:00`;
    return "";
}

const agenda: Command = {
    name: "agenda",
    description: "Mostra seus compromissos do Google Agenda",
    category: "admin",
    permission: "admin",
    usage: "agenda [hoje|amanhã|semana]",

    async execute({ userId, args, reply }) {
        const period = parsePeriod(args);
        if (!period) {
            const prefix = await safePrefix(userId);
            await reply(
                "❌ Opção inválida.\n" +
                    `Uso: *${prefix}agenda [hoje|amanhã|semana]*\n` +
                    `Exemplo: *${prefix}agenda semana*`,
            );
            return;
        }

        const clientId = process.env.GOOGLE_CLIENT_ID;
        const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
        if (!clientId || !clientSecret) {
            await reply(
                "📅 A integração com o Google Agenda está indisponível " +
                    "no momento. Tente novamente mais tarde.",
            );
            return;
        }

        try {
            const integration = await getIntegration(userId);
            if (!integration) {
                const prefix = await safePrefix(userId);
                await reply(
                    "📅 Você ainda não conectou sua agenda.\n\n" +
                        "Conecte sua conta Google em *Integrações* no " +
                        "painel: https://bot-orbit.space\n" +
                        `Depois é só usar *${prefix}agenda* aqui.`,
                );
                return;
            }
            const { refreshToken, permissions } = integration;
            if (!permissions.events) {
                await reply(
                    "📅 A leitura de eventos está desativada nas " +
                        "permissões do Google Agenda.\n\n" +
                        "Ative *Acessar eventos* em *Integrações* no " +
                        "painel ou no app para usar a agenda.",
                );
                return;
            }

            const timezone = await getUserTimezone(userId);

            const tokenResult = await fetchJson(
                "https://oauth2.googleapis.com/token",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/x-www-form-urlencoded",
                    },
                    body: new URLSearchParams({
                        client_id: clientId,
                        client_secret: clientSecret,
                        refresh_token: refreshToken,
                        grant_type: "refresh_token",
                    }).toString(),
                },
            );

            if (!tokenResult.ok) {
                const errorCode =
                    typeof tokenResult.data?.error === "string"
                        ? tokenResult.data.error
                        : "sem_codigo";
                console.error(
                    `[AGENDA] Refresh falhou (${tokenResult.status}): ${errorCode}`,
                );
                if (errorCode === "invalid_grant") {
                    await reply(
                        "📅 Sua conexão com o Google Agenda expirou ou " +
                            "foi revogada.\n\n" +
                            "Reconecte sua conta em *Integrações* no " +
                            "painel: https://bot-orbit.space",
                    );
                } else {
                    await reply(
                        "📅 Não foi possível consultar sua agenda agora. " +
                            "Tente novamente em instantes.",
                    );
                }
                return;
            }

            const accessToken = tokenResult.data?.access_token;
            if (typeof accessToken !== "string" || !accessToken) {
                console.error("[AGENDA] Refresh sem access_token.");
                await reply(
                    "📅 Não foi possível consultar sua agenda agora. " +
                        "Tente novamente em instantes.",
                );
                return;
            }

            const startOffset = period === "amanha" ? 1 : 0;
            const dayCount = period === "semana" ? 7 : 1;
            const startKey = addDays(todayKey(timezone), startOffset);
            const endKey = addDays(startKey, dayCount);

            const params = new URLSearchParams({
                timeMin: zonedMidnight(startKey, timezone).toISOString(),
                timeMax: zonedMidnight(endKey, timezone).toISOString(),
                singleEvents: "true",
                orderBy: "startTime",
                timeZone: timezone,
                maxResults: String(DISPLAY_LIMIT + 1),
            });
            const calendarIds = await listVisibleCalendarIds(accessToken, permissions);
            const results = await Promise.all(
                calendarIds.map((calendarId) =>
                    fetchJson(
                        "https://www.googleapis.com/calendar/v3/calendars/" +
                            `${encodeURIComponent(calendarId)}/events?` +
                            params.toString(),
                        {
                            method: "GET",
                            headers: {
                                Authorization: `Bearer ${accessToken}`,
                            },
                        },
                    ),
                ),
            );

            if (results.every((result) => !result.ok)) {
                console.error(
                    `[AGENDA] Consulta de eventos falhou (${results[0]?.status}).`,
                );
                await reply(
                    "📅 Não foi possível consultar sua agenda agora. " +
                        "Tente novamente em instantes.",
                );
                return;
            }

            const seen = new Set<string>();
            const merged: CalendarEvent[] = [];
            let hasNextPage = false;
            for (const result of results) {
                if (!result.ok) continue;
                if (typeof result.data?.nextPageToken === "string") {
                    hasNextPage = true;
                }
                const rawItems = result.data?.items;
                const items = Array.isArray(rawItems)
                    ? (rawItems as CalendarEvent[])
                    : [];
                for (const event of items) {
                    if (!event || event.status === "cancelled") continue;
                    const dedupeKey =
                        `${event.id ?? ""}|${eventSortKey(event)}|` +
                        `${event.summary ?? ""}`;
                    if (seen.has(dedupeKey)) continue;
                    seen.add(dedupeKey);
                    merged.push(event);
                }
            }
            merged.sort((a, b) =>
                eventSortKey(a).localeCompare(eventSortKey(b)),
            );
            const events = merged;
            const truncated = events.length > DISPLAY_LIMIT || hasNextPage;
            const shown = events.slice(0, DISPLAY_LIMIT);

            const title =
                period === "semana"
                    ? `📅 *Agenda da semana — ${formatShortDate(startKey)} a ` +
                      `${formatShortDate(addDays(endKey, -1))}*`
                    : period === "amanha"
                      ? `📅 *Agenda de amanhã — ${formatDayLabel(startKey)}*`
                      : `📅 *Agenda de hoje — ${formatDayLabel(startKey)}*`;

            if (shown.length === 0) {
                const emptyMessage =
                    period === "semana"
                        ? "Nenhum compromisso nos próximos 7 dias. 🎉"
                        : period === "amanha"
                          ? "Nenhum compromisso amanhã. 🎉"
                          : "Nenhum compromisso por hoje. 🎉";
                await reply(`${title}\n\n${emptyMessage}`);
                return;
            }

            const lines = [title, ""];
            if (period === "semana") {
                const groups = new Map<string, string[]>();
                for (const event of shown) {
                    let key = eventDayKey(event, timezone, startKey);
                    if (key < startKey) key = startKey;
                    const group = groups.get(key) ?? [];
                    group.push(formatEventLine(event, timezone, permissions.availability));
                    groups.set(key, group);
                }
                let first = true;
                for (const [key, groupLines] of groups) {
                    if (!first) lines.push("");
                    first = false;
                    lines.push(`*${formatDayLabel(key)}*`, ...groupLines);
                }
            } else {
                for (const event of shown) {
                    lines.push(formatEventLine(event, timezone, permissions.availability));
                }
            }

            if (truncated) {
                lines.push(
                    "",
                    `_Mostrando ${shown.length} eventos; há mais no período._`,
                );
            }

            await reply(lines.join("\n"));
        } catch (error) {
            console.error(
                "[AGENDA] Erro ao consultar agenda:",
                error instanceof Error ? error.message : "erro desconhecido",
            );
            await reply(
                "📅 Não foi possível consultar sua agenda agora. " +
                    "Tente novamente em instantes.",
            );
        }
    },
};

export default agenda;
