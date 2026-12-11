import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

const db = vi.hoisted(() => ({
    muteMember: vi.fn(),
    unmuteMember: vi.fn(),
    listMutedMembers: vi.fn(),
}));
vi.mock("../../database/muted-members.js", () => db);
vi.mock("../../database/settings.js", () => ({
    getCommandPrefix: async () => "/",
}));

import mute from "./mute.js";
import desmute from "./desmute.js";
import mutados from "./mutados.js";

const GROUP = "1@g.us";
const ADMIN = "10@s.whatsapp.net";
const BOT = "99@s.whatsapp.net";
const ALVO = "20@s.whatsapp.net";
const ALVO_LID = "555@lid";

const meta = {
    participants: [
        { id: ADMIN, admin: "admin" },
        { id: BOT, admin: "admin" },
        { id: ALVO_LID, lid: ALVO_LID, phoneNumber: ALVO, admin: null },
        { id: "30@s.whatsapp.net", admin: "admin" },
    ],
};

function ctx(text: string, info: object = {}, botAdmin = true) {
    const replies: { text: string; mentions?: string[] }[] = [];
    const [, ...args] = text.trim().split(/\s+/);
    const participants = botAdmin
        ? meta.participants
        : meta.participants.map((p) => (p.id === BOT ? { ...p, admin: null } : p));
    return {
        replies,
        ctx: {
            sock: { user: { id: BOT }, groupSettingUpdate: vi.fn() } as unknown as WASocket,
            userId: "u1",
            jid: GROUP,
            args,
            message: {
                key: { remoteJid: GROUP, participant: ADMIN, fromMe: false },
                message: { extendedTextMessage: { text, contextInfo: info } },
            } as WAMessage,
            groupMeta: { participants } as never,
            reply: async (t: string, mentions?: string[]) => {
                replies.push({ text: t, mentions });
            },
        },
    };
}

beforeEach(() => {
    Object.values(db).forEach((fn) => fn.mockReset());
});

describe("/mute @membro", () => {
    it("silencia pelo número e pelo LID do membro", async () => {
        db.muteMember.mockResolvedValue(true);
        const { ctx: c, replies } = ctx("/mute @x", { mentionedJid: [ALVO] });
        await mute.execute(c);
        const stored = db.muteMember.mock.calls.map((call) => call[2]).sort();
        expect(stored).toEqual([ALVO, ALVO_LID].sort());
        expect(replies[0]!.text).toContain("foi silenciado");
        expect(replies[0]!.mentions).toEqual([ALVO]);
    });

    it("aceita resposta a uma mensagem em vez de menção", async () => {
        db.muteMember.mockResolvedValue(true);
        const { ctx: c } = ctx("/mute", { participant: ALVO });
        await mute.execute(c);
        expect(db.muteMember).toHaveBeenCalled();
    });

    it("avisa quando o membro já estava silenciado", async () => {
        db.muteMember.mockResolvedValue(false);
        const { ctx: c, replies } = ctx("/mute @x", { mentionedJid: [ALVO] });
        await mute.execute(c);
        expect(replies[0]!.text).toContain("já está silenciado");
    });

    it("recusa admins e o próprio bot", async () => {
        const a = ctx("/mute @x", { mentionedJid: ["30@s.whatsapp.net"] });
        await mute.execute(a.ctx);
        expect(a.replies[0]!.text).toContain("admin");
        const b = ctx("/mute @x", { mentionedJid: [BOT] });
        await mute.execute(b.ctx);
        expect(db.muteMember).not.toHaveBeenCalled();
    });

    it("exige que o bot seja admin e que haja alvo", async () => {
        const a = ctx("/mute @x", { mentionedJid: [ALVO] }, false);
        await mute.execute(a.ctx);
        expect(a.replies[0]!.text).toContain("Preciso ser admin");
        const b = ctx("/mute");
        await mute.execute(b.ctx);
        expect(b.replies[0]!.text).toContain("Mencione");
        expect(db.muteMember).not.toHaveBeenCalled();
    });

    it("mantém /mute on|off para fechar e abrir o grupo", async () => {
        const { ctx: c, replies } = ctx("/mute on");
        await mute.execute(c);
        expect(c.sock.groupSettingUpdate).toHaveBeenCalledWith(GROUP, "announcement");
        expect(replies[0]!.text).toContain("Só admins podem falar");
        expect(db.muteMember).not.toHaveBeenCalled();
    });
});

describe("/desmute e /mutados", () => {
    it("libera o membro por todas as identidades", async () => {
        db.unmuteMember.mockResolvedValue(true);
        const { ctx: c, replies } = ctx("/desmute @x", { mentionedJid: [ALVO] });
        await desmute.execute(c);
        expect(db.unmuteMember).toHaveBeenCalledTimes(2);
        expect(replies[0]!.text).toContain("pode falar de novo");
    });

    it("lista cada pessoa uma vez, com menção", async () => {
        db.listMutedMembers.mockResolvedValue([ALVO, ALVO_LID]);
        const { ctx: c, replies } = ctx("/mutados");
        await mutados.execute(c);
        expect(replies[0]!.text).toContain("Silenciados (1)");
        expect(replies[0]!.mentions).toEqual([ALVO]);
    });

    it("informa quando ninguém está silenciado", async () => {
        db.listMutedMembers.mockResolvedValue([]);
        const { ctx: c, replies } = ctx("/mutados");
        await mutados.execute(c);
        expect(replies[0]!.text).toContain("Ninguém está silenciado");
    });
});
