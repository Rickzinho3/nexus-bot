
import type { Command } from "../types.js";
import {
    downloadContentFromMessage,
    type WAMessage,
} from "@whiskeysockets/baileys";
import sharp from "sharp";
// import ffmpegPath from "ffmpeg-static";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { getCommandPrefix } from "../../database/settings.js";

const require = createRequire(import.meta.url);
const ffmpegPath: string | null = require("ffmpeg-static");

type MediaMessage = {
    imageMessage?: any;
    videoMessage?: any;
};

async function downloadMedia(
    media: any,
    type: "image" | "video",
): Promise<Buffer> {
    const stream = await downloadContentFromMessage(media, type);
    const chunks: Buffer[] = [];

    for await (const chunk of stream) {
        chunks.push(Buffer.from(chunk));
    }

    return Buffer.concat(chunks);
}

function getQuotedMessage(message: WAMessage): WAMessage | undefined {
    return message.message?.extendedTextMessage?.contextInfo
        ?.quotedMessage
        ? ({
              key: {},
              message:
                  message.message.extendedTextMessage.contextInfo
                      .quotedMessage,
          } as WAMessage)
        : undefined;
}

function getMedia(message: WAMessage): {
    media: any;
    type: "image" | "video";
} | null {
    const content = message.message as MediaMessage | undefined;

    if (content?.imageMessage) {
        return { media: content.imageMessage, type: "image" };
    }

    if (content?.videoMessage) {
        return { media: content.videoMessage, type: "video" };
    }

    return null;
}

async function createAnimatedSticker(input: Buffer): Promise<Buffer> {
    if (!ffmpegPath) {
        throw new Error("FFmpeg não encontrado.");
    }

    const tempDirectory = path.join(
        process.cwd(),
        "temp",
        randomUUID(),
    );

    await mkdir(tempDirectory, { recursive: true });

    const inputPath = path.join(tempDirectory, "input.mp4");
    const outputPath = path.join(tempDirectory, "output.webp");

    try {
        await writeFile(inputPath, input);

        await new Promise<void>((resolve, reject) => {
            const ffmpegProcess = spawn(ffmpegPath, [
                "-y",
                "-i", inputPath,
                "-t", "6",
                "-vf",
                "fps=12,scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000",
                "-loop", "0",
                "-an",
                "-vcodec", "libwebp",
                "-quality", "65",
                "-compression_level", "4",
                outputPath,
            ]);

            ffmpegProcess.on("error", reject);

            ffmpegProcess.on("close", (code: number | null) => {
                if (code === 0) {
                    resolve();
                } else {
                    reject(new Error(`FFmpeg terminou com código ${code}`));
                }
            });
        });

        return await readFile(outputPath);
    } finally {
        await rm(tempDirectory, { recursive: true, force: true });
    }
}

const sticker: Command = {
    name: "sticker",
    description: "Transforma imagens e vídeos em figurinhas.",
    category: "figurinhas",
    aliases: ["s"],

    async execute({ sock, jid, userId, message }) {
        const media =
            getMedia(message) ??
            (() => {
                const quoted = getQuotedMessage(message);
                return quoted ? getMedia(quoted) : null;
            })();
        const prefix = await getCommandPrefix(userId);

        if (!media) {
            await sock.sendMessage(jid, {
                text: `❌ Envie uma foto ou vídeo com ${prefix}sticker, ou responda a uma mídia com esse comando.`,
            });
            return;
        }

        // await sock.sendMessage(jid, {
        //     text: "⏳ Criando sua figurinha...",
        // });

        try {
            const input = await downloadMedia(
                media.media,
                media.type,
            );

            let output: Buffer;

            if (media.type === "image") {
                output = await sharp(input)
                    .rotate()
                    .resize(512, 512, {
                        fit: "contain",
                        background: { r: 0, g: 0, b: 0, alpha: 0 },
                    })
                    .webp({ quality: 80 })
                    .toBuffer();
            } else {
                output = await createAnimatedSticker(input);
            }

            await sock.sendMessage(jid, {
                sticker: output,
            });
        } catch (error) {
            console.error("[STICKER] Erro:", error);

            await sock.sendMessage(jid, {
                text: "❌ Não consegui criar a figurinha. Verifique se a mídia é válida.",
            });
        }
    },
};

export default sticker;
