import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { GroupMetadata, WAMessage, WASocket } from "@whiskeysockets/baileys";
import {
    getOwnerJids,
    getSenderJid,
    getSenderJids,
    isGroupAdmin,
    isOwner,
    normalizeNumber,
} from "./permissions.js";

const OWNER_JID = "5511999999999@s.whatsapp.net";

function fakeMessage(overrides: Partial<WAMessage["key"]> = {}): WAMessage {
    return {
        key: {
            remoteJid: "120363000000000000@g.us",
            participant: OWNER_JID,
            fromMe: false,
            id: "TESTMSG",
            ...overrides,
        },
    } as WAMessage;
}

function fakeSock(): WASocket {
    return { user: { id: "5511888888888@s.whatsapp.net" } } as WASocket;
}

describe("normalizeNumber", () => {
    it("normaliza número com +, espaços e traços", () => {
        expect(normalizeNumber("+55 (11) 99999-9999")).toBe(OWNER_JID);
    });
    it("devolve vazio para entrada vazia", () => {
        expect(normalizeNumber("")).toBe("");
    });
});

describe("getOwnerJids", () => {
    const OLD_ENV = process.env.ADMIN_NUMBER;
    const OLD_ENVS = process.env.ADMIN_NUMBERS;
    beforeEach(() => {
        delete process.env.ADMIN_NUMBER;
        delete process.env.ADMIN_NUMBERS;
    });
    afterEach(() => {
        if (OLD_ENV !== undefined) process.env.ADMIN_NUMBER = OLD_ENV;
        else delete process.env.ADMIN_NUMBER;
        if (OLD_ENVS !== undefined) process.env.ADMIN_NUMBERS = OLD_ENVS;
        else delete process.env.ADMIN_NUMBERS;
    });
    it("lê ADMIN_NUMBER único", () => {
        process.env.ADMIN_NUMBER = "5511999999999";
        expect(getOwnerJids()).toEqual([OWNER_JID]);
    });
    it("lê ADMIN_NUMBERS com vários números", () => {
        process.env.ADMIN_NUMBERS = "5511999999999, 5511888888888";
        expect(getOwnerJids()).toEqual([
            OWNER_JID,
            "5511888888888@s.whatsapp.net",
        ]);
    });
    it("devolve lista vazia sem variável", () => {
        expect(getOwnerJids()).toEqual([]);
    });
});

describe("getSenderJids", () => {
    it("prefere o número de telefone (participantAlt) ao LID", () => {
        const senders = getSenderJids(
            fakeMessage({
                participant: "123456789012345@lid",
                participantAlt: OWNER_JID,
            }),
            fakeSock(),
        );
        expect(senders[0]).toBe(OWNER_JID);
        expect(senders).toContain("123456789012345@lid");
    });
});

describe("isOwner", () => {
    beforeEach(() => {
        process.env.ADMIN_NUMBER = "5511999999999";
    });
    afterEach(() => {
        delete process.env.ADMIN_NUMBER;
    });
    it("reconhece o número do dono", () => {
        expect(isOwner(fakeMessage(), fakeSock())).toBe(true);
    });
    it("nega outro número", () => {
        expect(
            isOwner(
                fakeMessage({ participant: "5511777777777@s.whatsapp.net" }),
                fakeSock(),
            ),
        ).toBe(false);
    });
    it("o número do bot não vale como dono", () => {
        expect(isOwner(fakeMessage({ fromMe: true }), fakeSock())).toBe(false);
    });

    it("reconhece o dono quando o WhatsApp identifica por LID", () => {
        expect(
            isOwner(
                fakeMessage({
                    participant: "123456789012345@lid",
                    participantAlt: OWNER_JID,
                }),
                fakeSock(),
            ),
        ).toBe(true);
    });

    it("nega LID sem o número do dono em participantAlt", () => {
        expect(
            isOwner(
                fakeMessage({
                    participant: "123456789012345@lid",
                    participantAlt: "5511777777777@s.whatsapp.net",
                }),
                fakeSock(),
            ),
        ).toBe(false);
    });
});

describe("isGroupAdmin", () => {
    const participants = [
        { id: OWNER_JID, admin: "admin" },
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
    it("dono que não é admin do grupo passa", () => {
        expect(isGroupAdmin(fakeMessage(), fakeSock(), [])).toBe(true);
    });

    it("reconhece admin identificado por LID", () => {
        expect(
            isGroupAdmin(
                fakeMessage({
                    participant: "123456789012345@lid",
                    participantAlt: OWNER_JID,
                }),
                fakeSock(),
                [{ id: "123456789012345@lid", admin: "admin" }],
            ),
        ).toBe(true);
    });
});
