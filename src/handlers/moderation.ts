
import type {
    WASocket,
    WAMessage,
} from "@whiskeysockets/baileys";

import { getModerationSettings } from "../database/moderation.js";
import { addWarning } from "../database/warnings.js";
import { applyWarningAction } from "./warning-actions.js";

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

export async function handleAntiLink(
    sock: WASocket,
    userId: string,
    jid: string,
    message: WAMessage,
    text: string,
): Promise<boolean> {
    try {
        console.log("[ANTI-LINK] Verificando grupo:", jid);

        const settings = await getModerationSettings(userId, jid);

        console.log("[ANTI-LINK] Configurações:", settings);

        if (!settings?.antiLinkEnabled) {
            console.log("[ANTI-LINK] Desativado ou sem configuração.");
            return false;
        }

        const links = extractLinks(text);

        console.log("[ANTI-LINK] Texto:", text);
        console.log("[ANTI-LINK] Links encontrados:", links);

        const blocked = containsBlockedLink(
            text,
            settings.allowAllLinks,
            settings.allowedDomains,
        );

        console.log("[ANTI-LINK] Link bloqueado:", blocked);

        if (!blocked) return false;

        const participantJid = message.key.participant;

        if (!participantJid) {
            console.log("[ANTI-LINK] Participante não identificado.");
            return false;
        }

        // Ignorar mensagens enviadas pelo próprio número do bot.
        if (message.key.fromMe) {
            console.log("[ANTI-LINK] Mensagem do próprio bot.");
            return false;
        }

        // Administradores não são moderados.
        const admin = await isGroupAdmin(
            sock,
            jid,
            participantJid,
        );

        console.log("[ANTI-LINK] É administrador:", admin);

        if (admin) return false;

        // Restrição direta ainda não implementada.
        if (settings.linkAction === "restrict") {
            console.warn("[ANTI-LINK] Restrict ainda não implementado.");
            return false;
        }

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

        console.log("[ANTI-LINK] Mensagem removida!");

        return true;
    } catch (error) {
        console.error("[ANTI-LINK] Erro ao moderar mensagem:", error);
        return false;
    }
}
