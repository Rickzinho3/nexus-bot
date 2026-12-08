import {
    getModerationSettings,
    setModerationFlag,
} from "../../database/moderation.js";
import { getCommandPrefix } from "../../database/settings.js";
import { parseToggleArg } from "./antilink.js";
import type { Command } from "../types.js";

export const antispam: Command = {
    name: "antispam",
    description: "Liga ou desliga o anti-spam neste grupo.",
    category: "admin",
    permission: "admin",
    usage: "antispam <on | off>",
    async execute({ userId, jid, args, reply }) {
        const prefix = await getCommandPrefix(userId);
        const rawArg = args[0];
        const enabled = parseToggleArg(rawArg);

        if (rawArg !== undefined && enabled === null) {
            await reply(`⚠️ Uso correto: ${prefix}antispam <on | off>`);
            return;
        }

        if (enabled === null) {
            const settings = await getModerationSettings(userId, jid);
            const current = settings?.antiSpamEnabled === true;
            await reply(
                `🚫 Anti-spam neste grupo: ${current ? "on" : "off"}.\nUse ${prefix}antispam <on | off> para alterar.`,
            );
            return;
        }

        await setModerationFlag(userId, jid, { antiSpamEnabled: enabled });
        await reply(
            enabled
                ? "✅ Anti-spam ativado neste grupo."
                : "❌ Anti-spam desativado neste grupo.",
        );
    },
};

export default antispam;
