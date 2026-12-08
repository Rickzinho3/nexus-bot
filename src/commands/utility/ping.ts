import { getWhatsAppConnectedAt } from "../../connection/whatsapp.js";
import { getBotStatusDetails } from "../../database/status.js";
import { formatDuration } from "../../utils/duration.js";
import type { Command } from "../types.js";

export const ping: Command = {
    name: "ping",
    description: "Verifica se o bot está online e mostra a latência",
    category: "utility",
    aliases: ["p"],
    async execute({ sock, userId, jid, reply }) {
        const startedAt = Date.now();
        const sent = await sock.sendMessage(jid, {
            text: "Medindo latência…",
        });
        const latencyMs = Date.now() - startedAt;

        const statusDetails = await getBotStatusDetails(userId);
        const online = statusDetails?.status === "online";

        let text: string;
        if (online) {
            const connectedAt = getWhatsAppConnectedAt(userId);
            const uptimeMs =
                connectedAt !== null
                    ? Date.now() - connectedAt
                    : process.uptime() * 1000;
            text = [
                "Status: on-line 🟢",
                `Latência: ${latencyMs}ms`,
                `On-line há: ${formatDuration(uptimeMs)}`,
            ].join("\n");
        } else {
            const lastSeenMs = statusDetails?.last_seen
                ? new Date(statusDetails.last_seen).getTime()
                : null;
            const offlineMs =
                lastSeenMs !== null ? Date.now() - lastSeenMs : 0;
            text = [
                "Status: off-line 🔴",
                `Latência: ${latencyMs}ms`,
                `Off-line há: ${formatDuration(offlineMs)}`,
            ].join("\n");
        }

        if (sent?.key) {
            await sock.sendMessage(jid, { text, edit: sent.key });
        } else {
            await reply(text);
        }
    },
};

export default ping;
