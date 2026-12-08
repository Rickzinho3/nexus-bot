import { describe, expect, it } from "vitest";
import type { GroupMetadata, WAMessage, WASocket } from "@whiskeysockets/baileys";
import { getSenderJids, isGroupAdmin } from "./permissions.js";

const ADMIN_JID = "5511999999999@s.whatsapp.net";

function fakeMessage(overrides: Partial<WAMessage["key"]> = {}): WAMessage {
    return {
        key: {
            remoteJid: "120363000000000000@g.us",
            participant: ADMIN_JID,
            fromMe: false,
            id: "TESTMSG",
            ...overrides,
        },
    } as WAMessage;
}

function fakeSock(): WASocket {
    return { user: { id: "5511888888888@s.whatsapp.net" } } as WASocket;
}

describe("getSenderJids", () => {
    it("prefere o número de telefone (participantAlt) ao LID", () => {
        const senders = getSenderJids(
            fakeMessage({
                participant: "123456789012345@lid",
                participantAlt: ADMIN_JID,
            }),
            fakeSock(),
        );
        expect(senders[0]).toBe(ADMIN_JID);
        expect(senders).toContain("123456789012345@lid");
    });
});

describe("isGroupAdmin", () => {
    const participants = [
        { id: ADMIN_JID, admin: "admin" },
        { id: "5511777777777@s.whatsapp.net", admin: null },
    ] as GroupMetadata["participants"];
    it("reconhece admin do grupo", () => {
        expect(isGroupAdmin(fakeMessage(), fakeSock(), participants)).toBe(true);
    });
    it("nega membro comum", () => {
        expect(
            isGroupAdmin(
                fakeMessage({ participant: "5511777777777@s.whatsapp.net" }),
                fakeSock(),
                participants,
            ),
        ).toBe(false);
    });

    it("reconhece admin identificado por LID", () => {
        expect(
            isGroupAdmin(
                fakeMessage({
                    participant: "123456789012345@lid",
                    participantAlt: ADMIN_JID,
                }),
                fakeSock(),
                [{ id: "123456789012345@lid", admin: "admin" }],
            ),
        ).toBe(true);
    });
});
