// toimg.ts
import { downloadMediaMessage } from "@whiskeysockets/baileys";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import type { Command } from "../types.js";

import { getCommandPrefix } from "../../database/settings.js";

const run = promisify(execFile);

const toimg: Command = {
    name: "toimg",
    description: "Converte figurinha em imagem ou vídeo",
    category: "figurinhas", // use o nome da sua categoria de figurinhas
    aliases: ["img"],

    async execute({ sock, message, userId, reply }) {
        const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const prefix = await getCommandPrefix(userId);

        if (!quoted?.stickerMessage) return void await reply(`Responda uma figurinha com ${prefix}toimg`);

        const chat = message.key.remoteJid!;
        let dir: string | undefined;
        try {
            const buf = await downloadMediaMessage({ key: message.key, message: quoted }, "buffer", {});
            const { pages = 1 } = await sharp(buf).metadata();

            if (pages === 1) {
                await sock.sendMessage(chat, { image: await sharp(buf).png().toBuffer() }, { quoted: message });
                return;
            }

            dir = await mkdtemp(join(tmpdir(), "toimg-"));
            const gif = join(dir, "a.gif");
            const mp4 = join(dir, "a.mp4");
            await writeFile(gif, await sharp(buf, { animated: true }).gif().toBuffer());
            await run("ffmpeg", ["-i", gif, "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
                "-pix_fmt", "yuv420p", mp4]);
            await sock.sendMessage(chat, { video: await readFile(mp4), gifPlayback: true }, { quoted: message });
        } catch (e) {
            console.error(e); // figurinhas Lottie (.was) não são suportadas
            await reply("Não consegui converter essa figurinha.");
        } finally {
            if (dir) await rm(dir, { recursive: true, force: true });
        }
    },
};

export default toimg;