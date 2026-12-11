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
import {
    MAX_SOUND_STICKER_SECONDS,
    sendSoundSticker,
} from "../../utils/sound-sticker.js";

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

/** Roda o ffmpeg e devolve o stderr (onde ele imprime o progresso). */
function runFfmpeg(args: string[]): Promise<string> {
    if (!ffmpegPath) {
        return Promise.reject(new Error("FFmpeg não encontrado."));
    }

    return new Promise<string>((resolve, reject) => {
        const ffmpegProcess = spawn(ffmpegPath, args);
        let stderr = "";

        ffmpegProcess.stderr?.on("data", (chunk: Buffer) => {
            stderr += chunk.toString();
        });

        ffmpegProcess.on("error", reject);

        ffmpegProcess.on("close", (code: number | null) => {
            if (code === 0) {
                resolve(stderr);
            } else {
                reject(new Error(`FFmpeg terminou com código ${code}`));
            }
        });
    });
}

/** Duração em segundos a partir do último `time=` do progresso do ffmpeg. */
function parseFfmpegSeconds(stderr: string): number {
    const matches = [...stderr.matchAll(/time=(\d+):(\d+):([\d.]+)/g)];
    const last = matches[matches.length - 1];

    if (!last) {
        return MAX_SOUND_STICKER_SECONDS;
    }

    const seconds =
        Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]);

    // Arredonda pra baixo: declarar duração maior que a do arquivo
    // faz o WhatsApp dar erro ao reproduzir o áudio.
    return Math.min(
        MAX_SOUND_STICKER_SECONDS,
        Math.max(1, Math.floor(seconds)),
    );
}

interface AnimatedSticker {
    webp: Buffer;
    /** Áudio do vídeo em Ogg/Opus, quando o vídeo tem som. */
    audio: { buffer: Buffer; seconds: number } | null;
}

async function createAnimatedSticker(
    input: Buffer,
): Promise<AnimatedSticker> {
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
    const audioPath = path.join(tempDirectory, "output.ogg");
    const audioTempPath = path.join(tempDirectory, "audio-temp.ogg");

    try {
        await writeFile(inputPath, input);

        await runFfmpeg([
            "-y",
            "-i", inputPath,
            "-t", String(MAX_SOUND_STICKER_SECONDS),
            "-vf",
            "fps=12,scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000",
            "-loop", "0",
            "-an",
            "-vcodec", "libwebp",
            "-quality", "65",
            "-compression_level", "4",
            outputPath,
        ]);

        const webp = await readFile(outputPath);

        // Figurinha com som: extrai o áudio do vídeo em Ogg/Opus.
        // O corte fica 0,1s abaixo da animação porque o Opus sai com
        // uns milissegundos a mais que o nominal, e áudio mais longo
        // que a figurinha faz o WhatsApp dar erro ao reproduzir.
        // A codificação em duas passadas (estéreo 64k -> mono 32k) é
        // o formato que toca de forma confiável no cliente.
        // Vídeo sem trilha de áudio (ou qualquer falha aqui) cai pra
        // figurinha animada comum.
        let audio: AnimatedSticker["audio"] = null;
        try {
            await runFfmpeg([
                "-y",
                "-i", inputPath,
                "-t", String(MAX_SOUND_STICKER_SECONDS - 0.1),
                "-vn",
                "-map", "0:a:0",
                "-c:a", "libopus",
                "-b:a", "64k",
                "-ac", "2",
                "-ar", "48000",
                audioTempPath,
            ]);

            const stderr = await runFfmpeg([
                "-y",
                "-i", audioTempPath,
                "-c:a", "libopus",
                "-b:a", "32k",
                "-ac", "1",
                "-ar", "48000",
                audioPath,
            ]);

            const buffer = await readFile(audioPath);
            if (buffer.length > 0) {
                audio = { buffer, seconds: parseFfmpegSeconds(stderr) };
            }
        } catch {
            audio = null;
        }

        return { webp, audio };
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

            if (media.type === "image") {
                const output = await sharp(input)
                    .rotate()
                    .resize(512, 512, {
                        fit: "contain",
                        background: { r: 0, g: 0, b: 0, alpha: 0 },
                    })
                    .webp({ quality: 80 })
                    .toBuffer();

                await sock.sendMessage(jid, {
                    sticker: output,
                });
                return;
            }

            const { webp, audio } = await createAnimatedSticker(input);

            if (audio) {
                try {
                    await sendSoundSticker(
                        sock,
                        jid,
                        webp,
                        audio.buffer,
                        audio.seconds,
                    );
                    return;
                } catch (error) {
                    // Se a figurinha com som falhar, manda a animada comum.
                    console.error("[STICKER] Erro na figurinha com som:", error);
                }
            }

            await sock.sendMessage(jid, {
                sticker: webp,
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
