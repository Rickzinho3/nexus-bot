import type { Command } from "../types.js";
import sharp from "sharp";

import { getCommandPrefix } from "../../database/settings.js";

/**
 * Datas dos lotes do Emoji Kitchen do Google. A mistura de dois emojis
 * é um PNG estático no CDN do Google, num padrão previsível:
 *   .../emojikitchen/<data>/u<emoji1>/u<emoji1>_u<emoji2>.png
 * Como nem todo par existe, sondamos as datas (HEAD em paralelo) e
 * usamos a mistura mais recente que responder. Isso evita carregar a
 * base inteira de combinações na memória (o bot roda com 512 MB).
 */
const KITCHEN_DATES = [
    "20201001", "20210218", "20210521", "20210831", "20211115",
    "20220110", "20220203", "20220406", "20220506", "20220815",
    "20220823", "20221101", "20221107", "20230118", "20230126",
    "20230127", "20230216", "20230221", "20230301", "20230405",
    "20230418", "20230421", "20230426", "20230803", "20230818",
    "20230821", "20231113", "20231128", "20240206", "20240214",
    "20240530", "20240610", "20240715", "20241021", "20241023",
    "20250130", "20250204", "20250430", "20250501", "20250519",
    "20250731", "20251029", "20260128", "20260202", "20260429",
];

const KITCHEN_BASE =
    "https://www.gstatic.com/android/keyboard/emojikitchen";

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

/**
 * Formas possíveis do emoji no padrão do Emoji Kitchen: com/sem o
 * seletor de variação (fe0f) e sem tom de pele, que a cozinha não usa.
 */
function codepointForms(emoji: string): string[] {
    const codepoints = [...emoji].map((char) =>
        char.codePointAt(0)!.toString(16),
    );
    const noSkinTone = codepoints.filter(
        (cp) => !["1f3fb", "1f3fc", "1f3fd", "1f3fe", "1f3ff"].includes(cp),
    );
    const forms = new Set<string>();
    const add = (cps: string[]) => {
        if (cps.length > 0) {
            forms.add(cps.map((cp) => `u${cp}`).join("-"));
        }
    };

    add(noSkinTone);
    add(noSkinTone.filter((cp) => cp !== "fe0f"));
    if (
        noSkinTone.length === 1 &&
        parseInt(noSkinTone[0], 16) < 0x3000
    ) {
        add([...noSkinTone, "fe0f"]);
    }

    return [...forms];
}

async function headOk(url: string): Promise<boolean> {
    try {
        const response = await fetch(url, {
            method: "HEAD",
            signal: AbortSignal.timeout(10_000),
        });
        return response.ok;
    } catch {
        return false;
    }
}

/** Cache de pares já sondados (a sondagem leva alguns segundos). */
const mixCache = new Map<string, string | null>();

/** Acha a URL da mistura mais recente dos dois emojis, se existir. */
async function findEmojiMixUrl(
    first: string,
    second: string,
): Promise<string | null> {
    const cacheKey = `${first}|${second}`;
    const cached = mixCache.get(cacheKey);
    if (cached !== undefined) {
        return cached;
    }

    const candidates: { date: string; url: string }[] = [];

    for (const formA of codepointForms(first)) {
        for (const formB of codepointForms(second)) {
            for (const date of KITCHEN_DATES) {
                candidates.push({
                    date,
                    url: `${KITCHEN_BASE}/${date}/${formA}/${formA}_${formB}.png`,
                });
                if (formA !== formB) {
                    candidates.push({
                        date,
                        url: `${KITCHEN_BASE}/${date}/${formB}/${formB}_${formA}.png`,
                    });
                }
            }
        }
    }

    const results = await Promise.all(
        candidates.map(async (item) =>
            (await headOk(item.url)) ? item : null,
        ),
    );
    const hits = results.filter(
        (item): item is { date: string; url: string } => item !== null,
    );

    if (hits.length === 0) {
        mixCache.set(cacheKey, null);
        return null;
    }

    hits.sort((a, b) => b.date.localeCompare(a.date));
    mixCache.set(cacheKey, hits[0].url);
    return hits[0].url;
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

        try {
            const url = await findEmojiMixUrl(first, second);

            if (!url) {
                await reply(
                    `😕 Não existe mistura de ${first} com ${second}. ` +
                        "Tente outra combinação!",
                );
                return;
            }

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
