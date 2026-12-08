// utils/mudarCargo.ts  (ajuste os caminhos conforme suas pastas)
import { jidNormalizedUser } from "@whiskeysockets/baileys";
import type { Command } from "../commands/types.js";


type Ctx = Parameters<Command["execute"]>[0];


export async function mudarCargo({ sock, message, reply, groupMeta }: Ctx, acao: "promote" | "demote") {
    const chat = message.key.remoteJid!;
    if (!chat.endsWith("@g.us")) return void await reply("Esse comando só funciona em grupos.");


    const meta = groupMeta ?? await sock.groupMetadata(chat);
    const { participants } = meta;


    // A pessoa pode vir identificada pelo número ou pelo LID
    const achar = (...ids: (string | null | undefined)[]) => {
        const alvos = ids.filter(Boolean).map((i) => jidNormalizedUser(i!));
        return participants.find((p: any) =>
            [p.id, p.lid, p.jid, p.phoneNumber]
                .some((i) => i && alvos.includes(jidNormalizedUser(i)))
        );
    };

    if (!message.key.fromMe && !achar(message.key.participant)?.admin)
        return void await reply("Só admins podem usar esse comando.");

    if (!achar(sock.user?.id, (sock.user as any)?.lid)?.admin)
        return void await reply("Preciso ser admin do grupo.");

    const info = message.message?.extendedTextMessage?.contextInfo;
    const alvo = achar(info?.mentionedJid?.[0] ?? info?.participant);
    if (!alvo) return void await reply(`Marque alguém ou responda uma mensagem com .${acao}`);

    if (acao === "promote" && alvo.admin) return void await reply("Essa pessoa já é admin.");
    if (acao === "demote" && !alvo.admin) return void await reply("Essa pessoa não é admin.");
    if (alvo.admin === "superadmin") return void await reply("Não dá pra rebaixar o criador do grupo.");


    try {
        if (acao === "promote") await sock.groupParticipantsUpdate(chat, [alvo.id], "promote");
        else await sock.groupParticipantsUpdate(chat, [alvo.id], "demote");
        await reply(`✅ ${acao === "promote" ? "Promovido" : "Rebaixado"}: @${alvo.id.split("@")[0]}`, [alvo.id]);
    } catch (e: any) {
        console.error(e);
        await reply("Falhou — verifique se o bot é admin.");
    }
}
