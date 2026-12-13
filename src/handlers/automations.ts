import type { WASocket, WAMessage } from "@whiskeysockets/baileys";
import {
    automationMatches,
    getActiveAutomationRules,
} from "../database/automations.js";
import { isGroupAdmin } from "./permissions.js";
import { notifyPush, pushDedupeHash } from "../notifications/push.js";

/**
 * Automações por palavra-chave. Chamado só para mensagens de grupo sem
 * prefixo de comando, depois da moderação (mute/anti-spam/anti-link).
 * Nunca responde às próprias mensagens (fromMe) para não criar loop.
 * No máximo uma regra dispara por mensagem (a primeira que casar).
 */

// Cooldown por regra+grupo, em memória (some no restart, sem custo).
const lastFired = new Map<string, number>();

export async function handleAutomation(
    sock: WASocket,
    userId: string,
    jid: string,
    message: WAMessage,
    text: string,
    participantName: string | null,
): Promise<boolean> {
    if (message.key.fromMe || !text.trim()) return false;

    let rules;
    try {
        rules = await getActiveAutomationRules(userId);
    } catch (error) {
        console.error("[AUTOMATIONS] Erro ao ler regras:", error);
        return false;
    }
    if (rules.length === 0) return false;

    const rule = rules.find(
        (candidate) =>
            (candidate.scope === "all" || candidate.groupJids.includes(jid)) &&
            automationMatches(candidate, text),
    );
    if (!rule) return false;

    const cooldownKey = `${rule.id}:${jid}`;
    const now = Date.now();
    const last = lastFired.get(cooldownKey) ?? 0;
    if (now - last < rule.cooldownSeconds * 1000) return false;

    // Metadados só quando precisa: ignorar admins ou variável {grupo}.
    let groupName = "";
    if (rule.ignoreAdmins || rule.response.includes("{grupo}")) {
        try {
            const meta = await sock.groupMetadata(jid);
            groupName = meta.subject ?? "";
            if (rule.ignoreAdmins && isGroupAdmin(message, sock, meta.participants)) {
                return false;
            }
        } catch {
            if (rule.ignoreAdmins) return false;
        }
    }

    const replyText = rule.response
        .replace(/\{nome\}/gi, participantName ?? "participante")
        .replace(/\{grupo\}/gi, groupName || "grupo")
        .slice(0, 2000);

    lastFired.set(cooldownKey, now);
    // Limpeza ocasional para o mapa não crescer sem limite.
    if (lastFired.size > 500) {
        for (const [key, at] of lastFired) {
            if (now - at > 86_400_000) lastFired.delete(key);
        }
    }

    await sock.sendMessage(
        jid,
        { text: replyText },
        rule.quoteReply ? { quoted: message } : undefined,
    );

    // No máximo 1 push por regra+grupo a cada 10 min (dedupe por janela),
    // mesmo que a automação responda várias vezes nesse período.
    notifyPush(
        userId,
        "automations",
        "Automação disparada",
        groupName
            ? `A regra "${rule.trigger.slice(0, 40)}" respondeu em ${groupName}.`
            : `A regra "${rule.trigger.slice(0, 40)}" respondeu em {grupo}.`,
        `automation:${rule.id}:${pushDedupeHash(jid)}:${Math.floor(now / 600_000)}`,
        { groupJid: jid },
    );
    return true;
}
