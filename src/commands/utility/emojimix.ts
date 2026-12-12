import type { Command } from "../types.js";
import getEmojiMixUrl from "emoji-mixer";
import sharp from "sharp";

import { getCommandPrefix } from "../../database/settings.js";

/**
 * Extrai os emojis de um texto, um por grafema (sequências com ZWJ,
 * tom de pele e seletor de variação contam como um emoji só).
 */
function extractEmojis(text: string): string[] {
    const segmenter = new Intl.Segmenter("pt-BR", {
        granularity: "grapheme",
    });
    const emojis: string[] = [];

    for (const { segment } of segmenter.segment(text)) {
        if (/\p{Extended_Pictographic}/u.test(segment)) {
            emojis.push(segment);
        }
    }

    return emojis;
}

const emojimix: Command = {
    name: "emojimix",
    description: "Mistura 2 emojis e envia o resultado como figurinha.",
    usage: "emojimix <emoji> <emoji>",
    category: "figurinhas",
    aliases: ["mix", "misturar"],

    async execute({ sock, jid, userId, args, reply }) {
        const [first, second] = extractEmojis(args.join(" "));

        if (!first || !second) {
            const prefix = await getCommandPrefix(userId);
            await reply(
                "❌ Envie 2 emojis para misturar.\n\n" +
                    `Exemplo: ${prefix}emojimix 🔥 😃`,
            );
            return;
        }

        const url = getEmojiMixUrl(first, second);

        if (!url) {
            await reply(
                `😕 Não existe mistura de ${first} com ${second}. ` +
                    "Tente outra combinação!",
            );
            return;
        }

        try {
            const response = await fetch(url, {
                signal: AbortSignal.timeout(30_000),
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const png = Buffer.from(await response.arrayBuffer());
            const webp = await sharp(png)
                .resize(512, 512, {
                    fit: "contain",
                    background: { r: 0, g: 0, b: 0, alpha: 0 },
                })
                .webp({ quality: 80 })
                .toBuffer();

            await sock.sendMessage(jid, { sticker: webp });
        } catch (error) {
            console.error("[EMOJIMIX] Erro:", error);
            await reply(
                "❌ Não consegui gerar a mistura agora. Tente de novo em instantes.",
            );
        }
    },
};

export default emojimix;
