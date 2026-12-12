import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WASocket } from "@whiskeysockets/baileys";

const { sendInteractive, generateWAMessageFromContent } = vi.hoisted(() => ({
    sendInteractive: vi.fn(async () => undefined),
    generateWAMessageFromContent: vi.fn(
        (_jid: string, content: unknown) => ({
            key: { id: "msg-1" },
            message: content,
        }),
    ),
}));

vi.mock("baileys-buttons", () => ({
    ctaCall: (displayText: string, phoneNumber: string) => ({
        name: "cta_call",
        buttonParamsJson: JSON.stringify({ displayText, phoneNumber }),
    }),
    ctaCopy: (displayText: string, copyCode: string) => ({
        name: "cta_copy",
        buttonParamsJson: JSON.stringify({ displayText, copyCode }),
    }),
    ctaUrl: (displayText: string, url: string) => ({
        name: "cta_url",
        buttonParamsJson: JSON.stringify({ displayText, url }),
    }),
    quickReply: (id: string, displayText: string) => ({
        name: "quick_reply",
        buttonParamsJson: JSON.stringify({ display_text: displayText, id }),
    }),
    sendInteractive,
}));

vi.mock("@whiskeysockets/baileys", () => ({
    generateWAMessageFromContent,
    proto: {
        Message: {
            InteractiveMessage: {
                create: (properties: unknown) => properties,
                Header: { create: (properties: unknown) => properties },
                Body: { create: (properties: unknown) => properties },
                Footer: { create: (properties: unknown) => properties },
                NativeFlowMessage: {
                    create: (properties: unknown) => properties,
                },
            },
        },
    },
}));

import { quickReplyButton, sendButtonsMessage } from "./buttons.ts/buttons.js";

const groupJid = "123@g.us";
const ana = "5511111111111@s.whatsapp.net";

function makeSock() {
    return {
        user: { id: "5599999999999@s.whatsapp.net" },
        relayMessage: vi.fn(async () => "msg-1"),
    } as unknown as WASocket & {
        relayMessage: ReturnType<typeof vi.fn>;
    };
}

describe("sendButtonsMessage", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("com mentions, monta a interativa com contextInfo.mentionedJid", async () => {
        const sock = makeSock();

        await sendButtonsMessage(sock, groupJid, {
            text: "A garrafa girou e parou em @5511111111111!",
            buttons: [quickReplyButton("vod:1:verdade", "Verdade")],
            mentions: [ana],
        });

        // O pacote não repassa menções; o caminho com mentions é o nosso.
        expect(sendInteractive).not.toHaveBeenCalled();
        expect(generateWAMessageFromContent).toHaveBeenCalledTimes(1);

        const content = generateWAMessageFromContent.mock.calls[0][1] as {
            viewOnceMessage: {
                message: {
                    interactiveMessage: {
                        contextInfo: { mentionedJid: string[] };
                        body: { text: string };
                    };
                };
            };
        };
        const interactive =
            content.viewOnceMessage.message.interactiveMessage;
        expect(interactive.contextInfo.mentionedJid).toEqual([ana]);
        expect(interactive.body.text).toContain("parou em");

        expect(sock.relayMessage).toHaveBeenCalledTimes(1);
        const relayOptions = sock.relayMessage.mock.calls[0][2] as {
            additionalNodes: { tag: string }[];
        };
        expect(relayOptions.additionalNodes[0].tag).toBe("biz");
    });

    it("sem mentions, continua usando o baileys-buttons", async () => {
        const sock = makeSock();

        await sendButtonsMessage(sock, groupJid, {
            text: "Escolha:",
            buttons: [quickReplyButton("id", "Texto")],
        });

        expect(sendInteractive).toHaveBeenCalledTimes(1);
        expect(generateWAMessageFromContent).not.toHaveBeenCalled();
        expect(sock.relayMessage).not.toHaveBeenCalled();
    });
});
