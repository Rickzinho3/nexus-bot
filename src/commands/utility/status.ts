import { pool } from "../../database/index.js";
import { getGroupSettings } from "../../database/group-settings.js";
import { getModerationSettings } from "../../database/moderation.js";
import { getWelcomeSettings } from "../../database/welcome.js";
import { getBotStatus } from "../../database/status.js";
import { getCommandPrefix } from "../../database/settings.js";
import type { Command } from "../types.js";

async function countActivityEvents(
    userId: string,
    groupJid: string,
    eventType: string,
): Promise<number> {
    try {
        const result = await pool.query<{ total: string }>(
            `SELECT COUNT(*)::text AS total
               FROM activity_logs a
               JOIN groups g ON g.id = a.group_id
              WHERE g.user_id = $1
                AND g.group_jid = $2
                AND a.event_type = $3`,
            [userId, groupJid, eventType],
        );
        return Number(result.rows[0]?.total ?? 0);
    } catch {
        return 0;
    }
}

async function countGroupWarnings(
    userId: string,
    groupJid: string,
): Promise<number> {
    try {
        const result = await pool.query<{ total: string }>(
            `SELECT COUNT(*)::text AS total
               FROM warnings w
               JOIN groups g ON g.id = w.group_id
              WHERE g.user_id = $1
                AND g.group_jid = $2`,
            [userId, groupJid],
        );
        return Number(result.rows[0]?.total ?? 0);
    } catch {
        return 0;
    }
}

export const status: Command = {
    name: "status",
    description: "Mostra o status deste grupo",
    category: "utility",
    aliases: ["sts"],
    async execute({ sock, userId, jid, reply, groupMeta }) {
        const metadata = groupMeta ?? (await sock.groupMetadata(jid));
        const participants = metadata.participants ?? [];
        const admins = participants.filter(
            (participant) =>
                participant.admin === "admin" ||
                participant.admin === "superadmin",
        );
        const botJid = sock.user?.id ?? "";
        const botIsAdmin = participants.some(
            (participant) =>
                (participant.id === botJid ||
                    participant.id.split(":")[0] === botJid.split(":")[0]) &&
                (participant.admin === "admin" ||
                    participant.admin === "superadmin"),
        );

        const prefix = await getCommandPrefix(userId);
        const [
            moderation,
            groupSettings,
            welcome,
            botStatus,
            warnings,
            linksBlocked,
            spamDetected,
        ] = await Promise.all([
            getModerationSettings(userId, jid),
            getGroupSettings(userId, jid),
            getWelcomeSettings(userId, jid),
            getBotStatus(userId),
            countGroupWarnings(userId, jid),
            countActivityEvents(userId, jid, "link_blocked"),
            countActivityEvents(userId, jid, "spam_detected"),
        ]);

        const welcomeOn =
            welcome?.enabled === true && welcome?.managed !== false;

        await reply(
            [
                `📊 *Status do grupo — ${metadata.subject}*`,
                "",
                `👥 Participantes: ${participants.length}`,
                `🛡️ Admins: ${admins.length}`,
                `🤖 Bot é admin: ${botIsAdmin ? "sim" : "não"}`,
                "",
                "*Moderação ativa:*",
                `• Anti-link: ${moderation?.antiLinkEnabled ? "on" : "off"} (ação: ${moderation?.linkAction ?? "delete"})`,
                `• Anti-spam: ${moderation?.antiSpamEnabled ? "on" : "off"} (ação: ${moderation?.spamAction ?? "warn"})`,
                `• Boas-vindas: ${welcomeOn ? "on" : "off"}`,
                "",
                `⚠️ Advertências no grupo: ${warnings}`,
                `🔗 Links bloqueados: ${linksBlocked}`,
                `🚫 Spams detectados: ${spamDetected}`,
                "",
                `🔤 Prefixo em uso: ${prefix}`,
                `⚙️ Gestão: ${groupSettings?.managed === false ? "pausada" : "ativa"}`,
                `📶 Status do bot: ${botStatus === "online" ? "on-line 🟢" : "off-line 🔴"}`,
            ].join("\n"),
        );
    },
};

export default status;
