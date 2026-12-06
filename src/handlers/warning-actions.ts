
import type { WASocket } from "@whiskeysockets/baileys";
import type { WarningResult } from "../database/warnings.js";
import { logActivityEvent } from "../database/activity.js";
import { restrictGroupTemporarily } from "./restriction.js";

export async function applyWarningAction(
    sock: WASocket,
    userId: string,
    groupJid: string,
    participantJid: string,
    warning: WarningResult,
): Promise<void> {
    const {
        warningCount,
        maxWarnings,
        actionOnLimit,
    } = warning;

    try {
        await logActivityEvent({
            userId,
            groupJid,
            eventType: "warning_applied",
            participantName: null,
            description: "Advertência aplicada",
        });
    } catch (error) {
        console.error("[ACTIVITY] Erro ao registrar advertência:", error);
    }

    if (warningCount < maxWarnings) {
        return;
    }

    const mention = `@${participantJid.split("@")[0]}`;

    if (actionOnLimit === "warn") {
        await sock.sendMessage(groupJid, {
            text:
                `⚠️ ${mention} atingiu o limite de advertências!\n` +
                `Total: ${warningCount}/${maxWarnings}`,
            mentions: [participantJid],
        });

        return;
    }

    if (actionOnLimit === "restrict") {
        try {
            await restrictGroupTemporarily(sock, groupJid, 60);
            await logActivityEvent({
                userId,
                groupJid,
                eventType: "restriction_applied",
                participantName: null,
                description: "Grupo restringido temporariamente",
            });

            await sock.sendMessage(groupJid, {
                text:
                    `🚫 O grupo foi restringido temporariamente após ${mention} ` +
                    `atingir ${warningCount}/${maxWarnings} advertências.`,
            });
        } catch (error) {
            console.error("[WARNINGS] Erro ao restringir grupo:", error);
        }

        return;
    }

    if (actionOnLimit === "remove") {
        try {
            await sock.groupParticipantsUpdate(
                groupJid,
                [participantJid],
                "remove",
            );

            const punishmentMessage =
                actionOnLimit === "restrict"
                    ? "foi removido temporariamente do grupo."
                    : "foi removido do grupo.";

            await sock.sendMessage(groupJid, {
                text:
                    `🚫 ${mention} atingiu o limite de advertências e ${punishmentMessage}\n` +
                    `Total: ${warningCount}/${maxWarnings}`,
                mentions: [participantJid],
            });
        } catch (error) {
            console.error("[WARNINGS] Erro ao aplicar punição:", error);

            await sock.sendMessage(groupJid, {
                text:
                    `❌ Não foi possível aplicar a punição a ${mention}.\n` +
                    `Verifique se o Nexus Bot é administrador do grupo.`,
                mentions: [participantJid],
            });
        }
    }
}
