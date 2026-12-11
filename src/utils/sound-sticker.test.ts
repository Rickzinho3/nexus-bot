import { describe, expect, it } from "vitest";
import { proto } from "@whiskeysockets/baileys";
import { ensureSoundStickerProto } from "./sound-sticker.js";

function soundStickerContent(): any {
    return {
        audioStickerMessage: {
            message: {
                stickerMessage: {
                    url: "https://mmg.whatsapp.net/sticker",
                    mimetype: "image/webp",
                    directPath: "/v/sticker",
                    mediaKey: new Uint8Array(32),
                    isAnimated: true,
                    width: 512,
                    height: 512,
                    audioMessage: {
                        url: "https://mmg.whatsapp.net/audio",
                        mimetype: "audio/ogg; codecs=opus",
                        directPath: "/v/audio",
                        mediaKey: new Uint8Array(32),
                        seconds: 5,
                        ptt: false,
                    },
                },
            },
        },
    };
}

function containsBytes(haystack: Uint8Array, needle: number[]): boolean {
    outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
        for (let j = 0; j < needle.length; j++) {
            if (haystack[i + j] !== needle[j]) {
                continue outer;
            }
        }
        return true;
    }
    return false;
}

describe("ensureSoundStickerProto", () => {
    it("preserva audioStickerMessage e o audioMessage no fromObject", () => {
        ensureSoundStickerProto();

        const message = (proto.Message as any).fromObject(
            soundStickerContent(),
        );

        expect(message.audioStickerMessage).toBeTruthy();
        const sticker =
            message.audioStickerMessage.message.stickerMessage;
        expect(sticker.mimetype).toBe("image/webp");
        expect(sticker.audioMessage).toBeTruthy();
        expect(sticker.audioMessage.mimetype).toBe(
            "audio/ogg; codecs=opus",
        );
        expect(sticker.audioMessage.seconds).toBe(5);
    });

    it("codifica os campos 134 (audioStickerMessage) e 26 (audioMessage)", () => {
        ensureSoundStickerProto();

        const message = (proto.Message as any).fromObject(
            soundStickerContent(),
        );
        const bytes = proto.Message.encode(message).finish();

        // Tags protobuf em varint: 1074 = [0xb2, 0x08], 210 = [0xd2, 0x01].
        expect(containsBytes(bytes, [0xb2, 0x08])).toBe(true);
        expect(containsBytes(bytes, [0xd2, 0x01])).toBe(true);
    });

    it("não altera mensagens comuns", () => {
        ensureSoundStickerProto();

        const message = proto.Message.fromObject({
            conversation: "oi",
        });
        const bytes = proto.Message.encode(message).finish();
        const decoded = proto.Message.decode(bytes);

        expect(decoded.conversation).toBe("oi");
        expect(containsBytes(bytes, [0xb2, 0x08])).toBe(false);
    });

    it("é idempotente", () => {
        ensureSoundStickerProto();
        ensureSoundStickerProto();

        const message = (proto.Message as any).fromObject(
            soundStickerContent(),
        );
        const bytes = proto.Message.encode(message).finish();

        expect(containsBytes(bytes, [0xb2, 0x08])).toBe(true);
    });
});
