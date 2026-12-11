// ttp.ts
import sharp from "sharp";
import type { Command } from "../types.js";
import { getCommandPrefix } from "../../database/settings.js";

const cores: Record<string, { fundo: string; texto: string }> = {
    branco:   { fundo: "#FFFFFF", texto: "black" },
    verde:    { fundo: "#8ACE00", texto: "black" },
    azul:     { fundo: "#0A5CFF", texto: "white" },
    rosa:     { fundo: "#FF8FCB", texto: "black" },
    vermelho: { fundo: "#E10600", texto: "white" },
};

const ttp: Command = {
    name: "brat",
    description: "Cria figurinha de texto estilo brat",
    category: "figurinhas",
    usage: 'brat <texto>',
    aliases: ["ttp"],

    async execute({ sock, message, args, userId, reply }) {
    const primeira = args[0]?.toLowerCase() ?? "";
    const temCor = Object.hasOwn(cores, primeira);
    const cor = cores[temCor ? primeira : "verde"]!;
    const entrada = args.slice(temCor ? 1 : 0).join(" ").trim();
    const prefix = await getCommandPrefix(userId);

    if (!entrada || entrada.length > 150)
        return void await reply(`Use: ${prefix}brat [verde|azul|rosa|vermelho] texto (até 150 caracteres)`);

        const seguro = entrada.toLowerCase()
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

        const texto = await sharp({ text: {
            text: `<span foreground="${cor.texto}">${seguro}</span>`,
            font: "Arial Narrow",
            width: 472, height: 472,
            align: "center", wrap: "word-char", rgba: true,
        } }).png().toBuffer();

        const base = await sharp({ create: { width: 512, height: 512, channels: 4, background: cor.fundo } })
            .composite([{ input: texto, gravity: "center" }])
            .png().toBuffer();

        const sticker = await sharp(base).blur(1.2).webp().toBuffer();
        await sock.sendMessage(message.key.remoteJid!, { sticker }, { quoted: message });
    },
};

export default ttp;