import {
    getModerationSettings,
    setModerationFlag,
} from "../../database/moderation.js";
import { getCommandPrefix } from "../../database/settings.js";
import type { Command } from "../types.js";

/**
 * Interpreta o argumento on/off dos comandos de moderação.
 * Retorna true para "on", false para "off" e null quando não há
 * argumento ou o argumento é inválido.
 */
export function parseToggleArg(arg: string | undefined): boolean | null {
    if (arg === undefined) {
        return null;
    }
    const value = arg.trim().toLowerCase();
    if (value === "on") {
        return true;
    }
    if (value === "off") {
        return false;
    }
    return null;
}

export const antilink: Command = {
    name: "antilink",
    description: "Liga ou desliga o anti-link neste grupo.",
    category: "admin",
    permission: "admin",
    usage: "antilink <on | off>",
    async execute({ userId, jid, args, reply }) {
        const prefix = await getCommandPrefix(userId);
        const rawArg = args[0];
        const enabled = parseToggleArg(rawArg);

        if (rawArg !== undefined && enabled === null) {
            await reply(`⚠️ Uso correto: ${prefix}antilink <on | off>`);
            return;
        }

        if (enabled === null) {
            const settings = await getModerationSettings(userId, jid);
            const current = settings?.antiLinkEnabled === true;
            await reply(
                `🔗 Anti-link neste grupo: ${current ? "on" : "off"}.\nUse ${prefix}antilink <on | off> para alterar.`,
            );
            return;
        }

        await setModerationFlag(userId, jid, { antiLinkEnabled: enabled });
        await reply(
            enabled
                ? "✅ Anti-link ativado neste grupo."
                : "❌ Anti-link desativado neste grupo.",
        );
    },
};

export default antilink;
