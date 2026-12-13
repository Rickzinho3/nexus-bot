
import type {
    WASocket,
    WAMessage,
} from "@whiskeysockets/baileys";

import {
    getModerationSettings,
    type ModerationSettings,
} from "../database/moderation.js";
import { addWarning } from "../database/warnings.js";
import { logActivityEvent } from "../database/activity.js";
import { applyWarningAction } from "./warning-actions.js";
import { restrictGroupTemporarily } from "./restriction.js";
import {
    notifyPush,
    participantLabel,
    pushDedupeHash,
} from "../notifications/push.js";

const URL_REGEX =
    /(?:https?:\/\/|www\.)[^\s<>{}]+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>{}]*)?/gi;

function extractLinks(text: string): string[] {
    return text.match(URL_REGEX) ?? [];
}

function normalizeDomain(link: string): string | null {
    try {
        const cleaned = link.replace(/[.,!?;:)\]}]+$/g, "");

        const url = new URL(
            cleaned.startsWith("www.") || !/^https?:\/\//i.test(cleaned)
                ? `https://${cleaned}`
                : cleaned,
        );

        return url.hostname.toLowerCase().replace(/^www\./, "");
    } catch {
        return null;
    }
}

function isAllowedDomain(
    domain: string,
    allowedDomains: string[],
): boolean {
    return allowedDomains.some((allowed) => {
        const normalized = allowed
            .toLowerCase()
            .replace(/^www\./, "");

        return (
            domain === normalized ||
            domain.endsWith(`.${normalized}`)
        );
    });
}

export function containsBlockedLink(
    text: string,
    allowAllLinks: boolean,
    allowedDomains: string[],
): boolean {
    const links = extractLinks(text);

    if (links.length === 0 || allowAllLinks) {
        return false;
    }

    return links.some((link) => {
        const domain = normalizeDomain(link);

        if (!domain) return false;

        return !isAllowedDomain(domain, allowedDomains);
    });
}

async function isGroupAdmin(
    sock: WASocket,
    groupJid: string,
    participantJid: string,
): Promise<boolean> {
    const metadata = await sock.groupMetadata(groupJid);

    const participant = metadata.participants.find(
        (member) =>
            member.id === participantJid ||
            member.phoneNumber === participantJid,
    );

    return (
        participant?.admin === "admin" ||
        participant?.admin === "superadmin"
    );
}

interface SpamState {
    timestamps: number[];
    fingerprints: Map<string, number[]>;
    lastActionAt: number;
}

const spamStates = new Map<string, SpamState>();

function getSpamState(key: string): SpamState {
    const state = spamStates.get(key) ?? {
        timestamps: [],
        fingerprints: new Map<string, number[]>(),
        lastActionAt: 0,
    };

    spamStates.set(key, state);
    return state;
}

function messageFingerprint(text: string): string {
    return text.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

async function recordActivity(
    userId: string,
    groupJid: string,
    eventType: "link_blocked" | "message_removed" | "spam_detected" | "restriction_applied",
    participantName: string | null,
    description: string,
): Promise<void> {
    try {
        await logActivityEvent({
            userId,
            groupJid,
            eventType,
            participantName,
            description,
        });
    } catch (error) {
        console.error("[ACTIVITY] Erro ao registrar moderação:", error);
    }
}

async function removeMessage(
    sock: WASocket,
    groupJid: string,
    message: WAMessage,
): Promise<void> {
    await sock.sendMessage(groupJid, { delete: message.key });
}

export async function handleAntiSpam(
    sock: WASocket,
    userId: string,
    jid: string,
    message: WAMessage,
    text: string,
): Promise<boolean> {
    let settings: ModerationSettings | null;

    try {
        settings = await getModerationSettings(userId, jid);
    } catch (error) {
        console.error("[ANTI-SPAM] Erro ao obter configurações:", error);
        return false;
    }

    if (!settings?.antiSpamEnabled || message.key.fromMe) return false;

    const participantJid = message.key.participant;

    if (!participantJid) return false;

    try {
        if (await isGroupAdmin(sock, jid, participantJid)) return false;
    } catch (error) {
        console.error("[ANTI-SPAM] Erro ao verificar administrador:", error);
        return false;
    }

    const now = Date.now();
    const intervalMs = Math.max(1, settings.intervalSeconds) * 1_000;
    const stateKey = `${userId}:${jid}:${participantJid}`;
    const state = getSpamState(stateKey);
    const cutoff = now - intervalMs;

    state.timestamps = state.timestamps.filter((timestamp) => timestamp >= cutoff);
    state.timestamps.push(now);

    const fingerprint = messageFingerprint(text);
    const repeated = state.fingerprints.get(fingerprint) ?? [];
    const recentRepeated = repeated.filter((timestamp) => timestamp >= cutoff);
    recentRepeated.push(now);
    state.fingerprints.set(fingerprint, recentRepeated);

    for (const [key, timestamps] of state.fingerprints) {
        if (timestamps.every((timestamp) => timestamp < cutoff)) {
            state.fingerprints.delete(key);
        }
    }

    const exceededRate = state.timestamps.length >= Math.max(1, settings.maxMessages);
    const repeatedTooOften =
        fingerprint.length > 0 &&
        recentRepeated.length >= Math.max(2, settings.repeatedMessages);

    if (!exceededRate && !repeatedTooOften) return false;

    await recordActivity(
        userId,
        jid,
        "spam_detected",
        message.pushName?.trim() || null,
        "Spam detectado",
    );

    const shouldAct = now - state.lastActionAt >= intervalMs;
    state.lastActionAt = now;

    if (settings.spamAction === "delete") {
        await removeMessage(sock, jid, message);
        await recordActivity(
            userId,
            jid,
            "message_removed",
            message.pushName?.trim() || null,
            "Mensagem removida por spam",
        );
        return true;
    }

    if (settings.spamAction === "restrict") {
        if (shouldAct) {
            try {
                await restrictGroupTemporarily(
                    sock,
                    jid,
                    settings.restrictionSeconds,
                );
                await recordActivity(
                    userId,
                    jid,
                    "restriction_applied",
                    message.pushName?.trim() || null,
                    "Grupo restringido temporariamente por spam",
                );
            } catch (error) {
                console.error("[ANTI-SPAM] Erro ao restringir grupo:", error);
            }
        }

        await removeMessage(sock, jid, message);
        return true;
    }

    if (shouldAct) {
        const warning = await addWarning({
            userId,
            groupJid: jid,
            participantJid,
            participantName: message.pushName || "Participante",
            reason: "Spam detectado.",
        });

        if (warning) {
            await sock.sendMessage(jid, {
                text:
                    `⚠️ @${participantJid.split("@")[0]}: spam detectado.\n` +
                    `${warning.message}\n\n` +
                    `Advertências: ${warning.warningCount}/${warning.maxWarnings}`,
                mentions: [participantJid],
            });
            // Um push por incidente: se a advertência já remove o membro,
            // quem avisa é o módulo member_removed (warning-actions).
            if (
                !(
                    warning.warningCount >= warning.maxWarnings &&
                    warning.actionOnLimit === "remove"
                )
            ) {
                notifyPush(
                    userId,
                    "moderation",
                    "Spam detectado",
                    `${participantLabel(participantJid, message.pushName)} foi advertido por spam em {grupo} (${warning.warningCount}/${warning.maxWarnings}).`,
                    `anti-spam-warn:${pushDedupeHash(jid)}:${pushDedupeHash(participantJid)}:${Math.floor(Date.now() / 60_000)}`,
                    { groupJid: jid },
                );
            }
            await applyWarningAction(sock, userId, jid, participantJid, warning);
        }
    }

    await removeMessage(sock, jid, message);
    return true;
}

export async function handleAntiLink(
    sock: WASocket,
    userId: string,
    jid: string,
    message: WAMessage,
    text: string,
): Promise<boolean> {
    try {
        const settings = await getModerationSettings(userId, jid);

        if (!settings?.antiLinkEnabled) {
            console.log("[ANTI-LINK] Desativado ou sem configuração.");
            return false;
        }

        const blocked = containsBlockedLink(
            text,
            settings.allowAllLinks,
            settings.allowedDomains,
        );

        if (!blocked) return false;

        const participantJid = message.key.participant;

        if (!participantJid) {
            return false;
        }

        // Ignorar mensagens enviadas pelo próprio número do bot.
        if (message.key.fromMe) {
            return false;
        }

        // Administradores não são moderados.
        const admin = await isGroupAdmin(
            sock,
            jid,
            participantJid,
        );

        if (admin) return false;

        if (settings.linkAction === "restrict") {
            try {
                await restrictGroupTemporarily(
                    sock,
                    jid,
                    settings.restrictionSeconds,
                );
                await recordActivity(
                    userId,
                    jid,
                    "restriction_applied",
                    message.pushName?.trim() || null,
                    "Grupo restringido temporariamente por link",
                );
            } catch (error) {
                console.error("[ANTI-LINK] Erro ao restringir grupo:", error);
            }
        }

        await recordActivity(
            userId,
            jid,
            "link_blocked",
            message.pushName?.trim() || null,
            "Link bloqueado",
        );

        let linkWarning: { warningCount: number; maxWarnings: number; actionOnLimit: string } | null =
            null;

        // Registrar advertência quando a ação for warn.
        if (settings.linkAction === "warn") {
            try {
                const warning = await addWarning({
                    userId,
                    groupJid: jid,
                    participantJid,
                    participantName: message.pushName || "Participante",
                    reason: "Envio de link não permitido.",
                });

                if (warning) {
                    linkWarning = warning;
                    console.log(
                        `[WARNINGS] ${participantJid}: ${warning.warningCount}/${warning.maxWarnings}`,
                    );

                    await sock.sendMessage(
                        jid,
                        {
                            text:
                                `${settings.linkMessage}\n\n` +
                                `${warning.message}\n\n` +
                                `Advertências: ${warning.warningCount}/${warning.maxWarnings}`,
                            mentions: [participantJid],
                        },
                        { quoted: message },
                    );

                    // Verificar e executar a punição automática.
                    await applyWarningAction(
                        sock,
                        userId,
                        jid,
                        participantJid,
                        warning,
                    );
                } else {
                    console.warn(
                        "[WARNINGS] Não foi possível registrar a advertência.",
                    );

                    await sock.sendMessage(jid, {
                        text: settings.linkMessage,
                        mentions: [participantJid],
                    });
                }
            } catch (error) {
                console.error(
                    "[WARNINGS] Erro ao registrar advertência:",
                    error,
                );

                await sock.sendMessage(jid, {
                    text: settings.linkMessage,
                    mentions: [participantJid],
                });
            }
        }

        // Excluir a mensagem com link proibido.
        await sock.sendMessage(jid, {
            delete: message.key,
        });

        await recordActivity(
            userId,
            jid,
            "message_removed",
            message.pushName?.trim() || null,
            "Mensagem removida por link bloqueado",
        );

        console.log("[ANTI-LINK] Mensagem removida!");

        // Um push por incidente: remoção no limite de advertências avisa
        // pelo módulo member_removed, sem duplicar aqui.
        if (
            !(
                linkWarning &&
                linkWarning.warningCount >= linkWarning.maxWarnings &&
                linkWarning.actionOnLimit === "remove"
            )
        ) {
            notifyPush(
                userId,
                "moderation",
                "Link removido",
                linkWarning
                    ? `${participantLabel(participantJid, message.pushName)} enviou um link não permitido em {grupo}. Advertência ${linkWarning.warningCount}/${linkWarning.maxWarnings}.`
                    : `${participantLabel(participantJid, message.pushName)} enviou um link não permitido em {grupo}.`,
                `anti-link:${pushDedupeHash(jid)}:${pushDedupeHash(participantJid)}:${Math.floor(Date.now() / 60_000)}`,
                { groupJid: jid },
            );
        }

        return true;
    } catch (error) {
        console.error("[ANTI-LINK] Erro ao moderar mensagem:", error);
        return false;
    }
}
