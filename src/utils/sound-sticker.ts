import {
    generateWAMessageFromContent,
    prepareWAMessageMedia,
    proto,
    type WASocket,
} from "@whiskeysockets/baileys";
import { randomBytes } from "node:crypto";

/**
 * Figurinha com som (audioStickerMessage).
 *
 * No protocolo do WhatsApp, a figurinha com som é uma mensagem
 * `audioStickerMessage` (campo 134 da Message, um FutureProofMessage)
 * envolvendo uma `stickerMessage` comum, e dentro dela um campo
 * `audioMessage` (campo 26 da StickerMessage) com o áudio em Ogg/Opus.
 * O WebP em si não guarda som: são dois arquivos ligados na mensagem.
 * Quem está numa versão antiga do WhatsApp vê só a figurinha animada.
 *
 * O Baileys 7.0.0 (versão fixada no package-lock) ainda não conhece
 * esses dois campos, então eles seriam descartados no encode. O patch
 * abaixo ensina o encoder em tempo de execução, sem mexer no
 * node_modules. Se um dia o Baileys for atualizado pra uma versão que
 * já conheça o campo, o patch vira no-op sozinho.
 */

// Tags protobuf (campo << 3 | wire type 2 = length-delimited).
const AUDIO_STICKER_TAG = 1074; // Message.audioStickerMessage (campo 134)
const STICKER_AUDIO_TAG = 210; // StickerMessage.audioMessage (campo 26)

/**
 * Duração máxima da figurinha animada, em segundos. O áudio é cortado
 * um pouco abaixo disso (ver sticker.ts): se o Ogg/Opus ficar mais
 * longo que a animação, o WhatsApp mostra o botão de reproduzir mas
 * dá erro ao tocar.
 */
export const MAX_SOUND_STICKER_SECONDS = 6;

let patched = false;

export function ensureSoundStickerProto(): void {
    if (patched) {
        return;
    }
    patched = true;

    const Message = proto.Message as any;
    const StickerMessage = proto.Message.StickerMessage as any;

    // Versão do Baileys que já conhece figurinha com som: nada a fazer.
    if ("audioStickerMessage" in Message.prototype) {
        return;
    }

    const originalMessageEncode = Message.encode.bind(Message);
    Message.encode = (message: any, writer: any) => {
        const w = originalMessageEncode(message, writer);
        if (message?.audioStickerMessage != null) {
            proto.Message.FutureProofMessage.encode(
                message.audioStickerMessage,
                w.uint32(AUDIO_STICKER_TAG).fork(),
            ).ldelim();
        }
        return w;
    };

    const originalMessageFromObject = Message.fromObject.bind(Message);
    Message.fromObject = (object: any) => {
        const message = originalMessageFromObject(object);
        if (object?.audioStickerMessage != null) {
            message.audioStickerMessage =
                proto.Message.FutureProofMessage.fromObject(
                    object.audioStickerMessage,
                );
        }
        return message;
    };

    const originalStickerEncode = StickerMessage.encode.bind(StickerMessage);
    StickerMessage.encode = (message: any, writer: any) => {
        const w = originalStickerEncode(message, writer);
        if (message?.audioMessage != null) {
            proto.Message.AudioMessage.encode(
                message.audioMessage,
                w.uint32(STICKER_AUDIO_TAG).fork(),
            ).ldelim();
        }
        return w;
    };

    const originalStickerFromObject =
        StickerMessage.fromObject.bind(StickerMessage);
    StickerMessage.fromObject = (object: any) => {
        const message = originalStickerFromObject(object);
        if (object?.audioMessage != null) {
            message.audioMessage = proto.Message.AudioMessage.fromObject(
                object.audioMessage,
            );
        }
        return message;
    };
}

/**
 * Envia uma figurinha animada com som: WebP animado + áudio Ogg/Opus.
 * Lança erro se o upload ou o envio falhar; quem chama decide o fallback.
 */
export async function sendSoundSticker(
    sock: WASocket,
    jid: string,
    webp: Buffer,
    ogg: Buffer,
    seconds: number,
): Promise<void> {
    ensureSoundStickerProto();

    // Nunca declarar duração maior que o teto da animação.
    seconds = Math.min(
        MAX_SOUND_STICKER_SECONDS,
        Math.max(1, Math.floor(seconds)),
    );

    const upload = sock.waUploadToServer;

    const { stickerMessage } = await prepareWAMessageMedia(
        { sticker: webp, isAnimated: true, width: 512, height: 512 },
        { upload },
    );
    if (!stickerMessage) {
        throw new Error("Não foi possível preparar a figurinha.");
    }
    stickerMessage.isAnimated = true;
    stickerMessage.width = 512;
    stickerMessage.height = 512;

    const { audioMessage } = await prepareWAMessageMedia(
        {
            audio: ogg,
            mimetype: "audio/ogg; codecs=opus",
            ptt: false,
            seconds,
        },
        { upload },
    );
    if (!audioMessage) {
        throw new Error("Não foi possível preparar o áudio da figurinha.");
    }
    audioMessage.seconds = seconds;
    audioMessage.ptt = false;

    (stickerMessage as any).audioMessage = audioMessage;

    const content = {
        audioStickerMessage: { message: { stickerMessage } },
        messageContextInfo: { messageSecret: randomBytes(32) },
    } as any;

    const waMessage = generateWAMessageFromContent(jid, content, {
        userJid: sock.user?.id as string,
    });

    await sock.relayMessage(jid, waMessage.message as proto.IMessage, {
        messageId: waMessage.key.id as string,
    });
}
