import type { Command } from "../types.js";


export const link: Command = {
    name: "link",
    description: "Envia o link de convite do grupo.",
    category: "utility",
    usage: "link",
    async execute({ sock, jid, reply }) {
        try {
            const code = await sock.groupInviteCode(jid);
            await reply(`Código de convite do grupo:\n\nhttps://chat.whatsapp.com/${code}`);
        } catch {
            await reply(
                "⚠️ Não consegui gerar o link de convite. O bot precisa ser admin do grupo.",
            );
        }
    },
};
export default link;
