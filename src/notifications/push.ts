import { randomUUID } from "node:crypto";
import {
    claimPushEvent,
    countPushEventsLastHour,
    deletePushTokens,
    getPushGroupName,
    getPushTarget,
    type PushModule,
    type PushTarget,
} from "../database/push.js";

export type { PushModule };

/**
 * Envio de notificações push via Expo Push API.
 *
 * notifyPush é fire-and-forget: nunca lança e nunca bloqueia o handler que
 * chamou (moderação, conexão, automação). Respeita as preferências do dono
 * (enabled + módulo), o limite de moderação por hora e o dedupe por
 * push_events. Sem dependência nova: só fetch global e o pool pg existente.
 *
 * Semântica dos módulos de conexão (para não duplicar o mesmo evento):
 * - whatsapp_connection: novo pareamento (primeira conexão), reconexão
 *   após mais de 2 min off-line, sessão encerrada (loggedOut) e
 *   desconexão manual pelo painel/app.
 * - bot_status: sessão restaurada na subida do serviço (primeira abertura
 *   da conexão neste processo, sem novo pareamento) e off-line final
 *   quando as tentativas de reconexão se esgotam.
 * Queda transitória que reconecta em até 2 min não notifica em nenhum dos
 * dois. Cada evento vai para um único módulo: desligar um módulo no app
 * silencia os eventos dele, sem cair no outro.
 */

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_TIMEOUT_MS = 10_000;
const CACHE_TTL_MS = 30_000;
const GROUP_NAME_CACHE_TTL_MS = 5 * 60_000;
/** Offline por mais que isso vira "reconectado"; abaixo é queda transitória. */
const RECONNECT_NOTIFY_AFTER_MS = 2 * 60_000;
/** Janela de dedupe dos eventos de conexão (anti loop de restart). */
const CONNECTION_DEDUPE_WINDOW_MS = 10 * 60_000;

interface CachedTarget {
    at: number;
    target: PushTarget;
}

const targetCache = new Map<string, CachedTarget>();
const groupNameCache = new Map<string, { at: number; name: string | null }>();

async function getCachedTarget(userId: string): Promise<PushTarget> {
    const cached = targetCache.get(userId);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
        return cached.target;
    }
    const target = await getPushTarget(userId);
    targetCache.set(userId, { at: Date.now(), target });
    return target;
}

async function resolveGroupName(
    userId: string,
    groupJid: string,
): Promise<string> {
    const key = `${userId}:${groupJid}`;
    const cached = groupNameCache.get(key);
    if (cached && Date.now() - cached.at < GROUP_NAME_CACHE_TTL_MS) {
        return cached.name ?? "um grupo";
    }
    let name: string | null = null;
    try {
        name = await getPushGroupName(userId, groupJid);
    } catch {
        name = null;
    }
    groupNameCache.set(key, { at: Date.now(), name });
    return name ?? "um grupo";
}

/**
 * Nome de exibição do participante sem expor o número completo: usa o nome
 * quando disponível; senão, só os 4 últimos dígitos (ex.: "membro •••1234").
 */
export function participantLabel(
    participantJid: string,
    participantName?: string | null,
): string {
    const name = participantName?.trim();
    if (name) return name.slice(0, 60);
    const digits = participantJid.split("@")[0]?.replace(/\D/g, "") ?? "";
    return digits.length >= 4
        ? `membro •••${digits.slice(-4)}`
        : "um membro";
}

/** Hash curto e estável para dedupe_key sem gravar o JID/número inteiro. */
export function pushDedupeHash(value: string): string {
    let hash = 5381;
    for (let i = 0; i < value.length; i++) {
        hash = ((hash << 5) + hash + value.charCodeAt(i)) >>> 0;
    }
    return hash.toString(36);
}

export interface NotifyPushOptions {
    /** Se informado, "{grupo}" no corpo é trocado pelo nome do grupo. */
    groupJid?: string;
}

interface ExpoTicket {
    status?: string;
    message?: string;
    details?: { error?: string };
}

async function sendToExpo(
    userId: string,
    module: PushModule,
    tokens: string[],
    title: string,
    body: string,
): Promise<void> {
    const messages = tokens.map((to) => ({
        to,
        title,
        body,
        sound: "default",
        priority: "high",
        data: { module },
    }));

    const response = await fetch(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
        },
        body: JSON.stringify(messages),
        signal: AbortSignal.timeout(EXPO_TIMEOUT_MS),
    });

    if (!response.ok) {
        console.error(
            `[PUSH] Expo respondeu ${response.status} (${module}).`,
        );
        return;
    }

    const payload = (await response.json().catch(() => null)) as {
        data?: ExpoTicket[];
    } | null;
    const tickets = Array.isArray(payload?.data) ? payload.data : [];

    const deadTokens: string[] = [];
    tickets.forEach((ticket, index) => {
        if (
            ticket?.status === "error" &&
            ticket.details?.error === "DeviceNotRegistered" &&
            tokens[index]
        ) {
            deadTokens.push(tokens[index]);
        }
    });

    if (deadTokens.length > 0) {
        await deletePushTokens(deadTokens);
        // Token removido não pode continuar no cache de 30s.
        targetCache.delete(userId);
        console.log(
            `[PUSH] ${deadTokens.length} token(s) inválido(s) removido(s).`,
        );
    }
}

async function sendPush(
    userId: string,
    module: PushModule,
    title: string,
    body: string,
    dedupeKey?: string,
    options?: NotifyPushOptions,
): Promise<void> {
    if (!userId?.trim()) return;

    const { preferences, tokens } = await getCachedTarget(userId);
    if (!preferences?.enabled || !preferences[module]) return;
    if (tokens.length === 0) return;

    if (module === "moderation") {
        const limit = preferences.moderation_hourly_limit;
        if (limit <= 0) return;
        const sentLastHour = await countPushEventsLastHour(userId, module);
        if (sentLastHour >= limit) return;
    }

    // Registra antes de enviar: se a Expo falhar, o dedupe já consumido
    // evita rajada de retentativas do mesmo incidente.
    const claimed = await claimPushEvent(
        userId,
        module,
        dedupeKey ?? `auto:${randomUUID()}`,
    );
    if (!claimed) return;

    let finalBody = body;
    if (options?.groupJid && finalBody.includes("{grupo}")) {
        const groupName = await resolveGroupName(userId, options.groupJid);
        finalBody = finalBody.replaceAll("{grupo}", groupName);
    }

    await sendToExpo(
        userId,
        module,
        tokens,
        title.slice(0, 100),
        finalBody.slice(0, 240),
    );
}

/**
 * Dispara um push sem bloquear quem chamou. Erros são só logados —
 * notificação nunca pode derrubar moderação, conexão ou automação.
 */
export function notifyPush(
    userId: string,
    module: PushModule,
    title: string,
    body: string,
    dedupeKey?: string,
    options?: NotifyPushOptions,
): void {
    void sendPush(userId, module, title, body, dedupeKey, options).catch(
        (error) => {
            console.error(`[PUSH] Erro ao enviar (${module}):`, error);
        },
    );
}

// ---------------------------------------------------------------------------
// Estado de conexão por usuário (em memória, some no restart — de propósito:
// a primeira abertura após o restart é justamente o "bot online").
// ---------------------------------------------------------------------------

interface ConnectionPushState {
    /** Já abriu conexão neste processo (distingue boot de reconexão). */
    openedInProcess: boolean;
    /** Quando caiu (transitório ou final), para medir o tempo off-line. */
    offlineSince?: number;
    /** Última queda foi final (manual/loggedOut/esgotado): a próxima
     * abertura sempre avisa "conectado", mesmo se voltar em <2 min —
     * quem desconectou de propósito e reconectou espera o aviso. */
    finalDisconnect?: boolean;
}

const connectionStates = new Map<string, ConnectionPushState>();

function connectionState(userId: string): ConnectionPushState {
    let state = connectionStates.get(userId);
    if (!state) {
        state = { openedInProcess: false };
        connectionStates.set(userId, state);
    }
    return state;
}

function connectionWindowKey(prefix: string): string {
    return `${prefix}:${Math.floor(Date.now() / CONNECTION_DEDUPE_WINDOW_MS)}`;
}

/**
 * Conexão do WhatsApp abriu. Decide entre bot_status (boot),
 * whatsapp_connection (novo pareamento ou reconexão após >2 min) ou
 * silêncio (queda transitória curta).
 */
export function noteWhatsAppOpen(
    userId: string,
    options: { isNewLogin?: boolean } = {},
): void {
    const state = connectionState(userId);
    const now = Date.now();
    const firstOpenInProcess = !state.openedInProcess;
    const offlineSince = state.offlineSince;
    const afterFinalDisconnect = state.finalDisconnect === true;
    state.openedInProcess = true;
    state.offlineSince = undefined;
    state.finalDisconnect = false;

    if (options.isNewLogin || afterFinalDisconnect) {
        notifyPush(
            userId,
            "whatsapp_connection",
            "WhatsApp conectado",
            "Seu WhatsApp foi conectado ao Orbit.",
            // Chave pelo início da queda: reconectar de novo depois de
            // outra desconexão avisa de novo, sem a janela de 10 min
            // engolir o segundo aviso.
            offlineSince
                ? `connected:${offlineSince}`
                : connectionWindowKey("connected"),
        );
        return;
    }

    if (firstOpenInProcess) {
        notifyPush(
            userId,
            "bot_status",
            "Bot online",
            "O Orbit restaurou a sessão e está online.",
            connectionWindowKey("online"),
        );
        return;
    }

    if (offlineSince && now - offlineSince > RECONNECT_NOTIFY_AFTER_MS) {
        notifyPush(
            userId,
            "whatsapp_connection",
            "WhatsApp reconectado",
            "A conexão com o WhatsApp foi restabelecida.",
            `reconnected:${offlineSince}`,
        );
    }
    // Offline por até 2 min: queda transitória, sem push.
}

/** Queda que ainda vai tentar reconectar: só marca o início do off-line. */
export function noteWhatsAppTransientClose(
    userId: string,
    wasConnected: boolean,
): void {
    if (!wasConnected) return;
    const state = connectionState(userId);
    state.offlineSince ??= Date.now();
}

export type WhatsAppFinalDisconnectReason =
    | "logged_out"
    | "manual"
    | "reconnect_exhausted";

/** Desconexão final (não vai reconectar sozinho): notifica uma vez. */
export function noteWhatsAppFinalDisconnect(
    userId: string,
    reason: WhatsAppFinalDisconnectReason,
    wasConnected: boolean,
): void {
    const state = connectionState(userId);
    state.offlineSince ??= Date.now();

    // Nunca chegou a conectar neste processo (ex.: desistiu no QR):
    // não é "desconectado", então não notifica.
    if (!wasConnected && !state.openedInProcess) return;
    state.finalDisconnect = true;

    if (reason === "reconnect_exhausted") {
        notifyPush(
            userId,
            "bot_status",
            "Bot offline",
            "Não foi possível reconectar ao WhatsApp após várias tentativas.",
            connectionWindowKey("offline:exhausted"),
        );
        return;
    }

    notifyPush(
        userId,
        "whatsapp_connection",
        "WhatsApp desconectado",
        reason === "logged_out"
            ? "A sessão foi encerrada. Reconecte pelo painel do Orbit."
            : "A conexão com o WhatsApp foi encerrada manualmente.",
        connectionWindowKey(`disconnected:${reason}`),
    );
}
