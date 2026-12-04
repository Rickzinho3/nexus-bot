
import type { WASocket } from "@whiskeysockets/baileys";
import type { WarningResult } from "../database/warnings.js";

export async function applyWarningAction(
    sock: WASocket,
    groupJid: string,
    participantJid: string,
    warning: WarningResult,
): Promise<void> {
    const {
        warningCount,
        maxWarnings,
        actionOnLimit,
    } = warning;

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

    if (actionOnLimit === "restrict" || actionOnLimit === "remove") {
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
