// utils/grupo.ts
import { jidNormalizedUser } from "@whiskeysockets/baileys";
import type { Command } from "../commands/types.js";


export type Ctx = Parameters<Command["execute"]>[0];


// Retorna os dados do grupo se quem chamou for admin
export async function exigirAdmin({ sock, message, reply, groupMeta }: Ctx) {
    const chat = message.key.remoteJid!;
    if (!chat.endsWith("@g.us")) return void await reply("Só funciona em grupos.");


    const meta = groupMeta ?? await sock.groupMetadata(chat);
    const achar = (id?: string | null) => id ? meta.participants.find((p: any) =>
        [p.id, p.lid, p.jid, p.phoneNumber]
            .some((i) => i && jidNormalizedUser(i) === jidNormalizedUser(id))) : undefined;


    if (!message.key.fromMe && !achar(message.key.participant)?.admin)
        return void await reply("Só admins podem usar esse comando.");


    const botAdmin = achar(sock.user?.id)?.admin || achar((sock.user as any)?.lid)?.admin;
    return { chat, meta, botAdmin };
}
