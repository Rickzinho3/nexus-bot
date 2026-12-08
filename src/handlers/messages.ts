import type {
    GroupMetadata,
    WASocket,
    WAMessage,
} from "@whiskeysockets/baileys";
import { getSenderJid, isGroupAdmin, isOwner } from "./permissions.js";
import { getCommand } from "../commands/index.js";
import { logActivityEvent } from "../database/activity.js";
import { isDashboardGroupActive } from "../database/groupDashboard.js";
import { getCommandPrefix } from "../database/settings.js";
import { registerGroupMessage } from "../database/ranking.js";
import { getGroupSettings } from "../database/group-settings.js";
import { handleAntiLink, handleAntiSpam } from "./moderation.js";

async function recordMessageProcessed(
    userId: string,
    groupId: string,
    participantName: string | null,
    description: string,
): Promise<void> {
    try {
        await logActivityEvent({
            userId,
            groupId,
            eventType: "message_processed",
            participantName,
            description,
        });
    } catch (error) {
        console.error("Erro ao registrar mensagem processada:", error);
    }
}

export async function handleMessage(sock: WASocket, message: WAMessage) {
    const jid = message.key.remoteJid;
    if (!jid || !message.message) return;

    const isGroup = jid.endsWith("@g.us");
    const userId = message.key.participant || jid;
    const text =
        message.message.conversation ||
        message.message.extendedTextMessage?.text ||
        "";

    if (!text) return;

    const prefix = await getCommandPrefix();
    const isCommand = text.startsWith(prefix);

    if (isGroup) {
        await registerGroupMessage(jid, userId);
    }

    if (isGroup) {
        const blocked = await handleAntiLink(sock, message, text);
        if (blocked) return;
        const spamBlocked = await handleAntiSpam(sock, message, text);
        if (spamBlocked) return;
    }

    if (!isCommand) return;

    const args = text.slice(prefix.length).trim().split(/\s+/);
    const commandName = args.shift()?.toLowerCase();
    if (!commandName) return;

    const command = getCommand(commandName);
    if (!command) return;

    const reply = async (text: string) => {
        await sock.sendMessage(jid, { text }, { quoted: message });
    };

    const trimmed = text.slice(prefix.length).trim();

    if (isGroup) {
        const { getGroupSettings: readSettings } = await import(
            "../database/group-settings.js"
        );
        const settings = await readSettings(jid);
        const isGroupPaused = settings.paused;
        if (isGroupPaused && command.name !== "pause" && !isOwner(message, sock)) {
            await reply("⏸️ Este grupo está pausado. Apenas o dono pode usar comandos.");
            return;
        }
        if (isGroupPaused && command.name !== "pause") {
            await command.execute({ sock, userId, jid, args, message, reply });
            return;
        }
    }

    // VERIFICAR PERMISSÕES
    const senderJid = getSenderJid(message, sock);
    const owner = isOwner(message, sock);
    let groupMeta: GroupMetadata | undefined;
    let groupAdmin = false;
    if (command.permission === "admin") {
        try {
            groupMeta = await sock.groupMetadata(jid);
            groupAdmin = isGroupAdmin(message, sock, groupMeta.participants);
        } catch {
            groupMeta = undefined;
            groupAdmin = false;
        }
    }
    const negar = async () => {
        console.log(`[permissão] Negado: ${command.name} para ${senderJid}`);
        await sock.sendMessage(jid,
            { text: "Você não tem permissão para executar este comando." },
            { quoted: message });
    };
    if (command.permission === "owner" && !owner) {
        await negar();
        return;
    }
    if (command.permission === "admin" && !groupAdmin && !owner) {
        await negar();
        return;
    }
    // EXECUTAR COMANDO
    await command.execute({
        sock, userId, jid, args, message, reply,
        senderJid, isOwner: owner, isGroupAdmin: groupAdmin, groupMeta,
    });

    const participantName =
        message.pushName || message.key.participant || userId;
    const description = `Comando executado: ${prefix}${trimmed}`;
    await recordMessageProcessed(userId, jid, participantName, description);
}
