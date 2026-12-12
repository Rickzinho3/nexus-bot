import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

const { sendButtonsMessage } = vi.hoisted(() => ({
    sendButtonsMessage: vi.fn(async () => undefined),
}));

vi.mock("../utils/buttons.ts/buttons.js", () => ({
    quickReplyButton: (id: string, displayText: string) => ({
        id,
        displayText,
    }),
    sendButtonsMessage,
}));

import {
    parseRoletaChoice,
    roletaMessage,
    roletaUsageMessage,
    spinRoleta,
} from "./roleta.js";
import { canonicalParticipantJid } from "./participants.js";
import { shipMessage, shipPercentage, shipPhrase } from "./ship.js";
import {
    DESAFIO_CHALLENGES,
    VERDADE_QUESTIONS,
} from "./verdade-desafio-content.js";
import {
    answerProposal,
    clearPendingProposals,
    divorce,
    listCouples,
    proposeMarriage,
    type MarriageStore,
} from "./casamento.js";
import {
    clearPendingVodRounds,
    handleVodResponse,
    startVodRound,
} from "./vod.js";
import type { Marriage } from "../database/marriages.js";

const userId = "user-1";
const groupJid = "123@g.us";
const ana = "5511111111111@s.whatsapp.net";
const bruno = "5522222222222@s.whatsapp.net";
const carla = "5533333333333@s.whatsapp.net";

function makeMarriageStore(): MarriageStore & { marriages: Marriage[] } {
    const marriages: Marriage[] = [];

    return {
        marriages,
        async getMarriageFor(_userId, _groupJid, participantJid) {
            return (
                marriages.find(
                    (marriage) =>
                        marriage.participantAJid === participantJid ||
                        marriage.participantBJid === participantJid,
                ) ?? null
            );
        },
        async listMarriages() {
            return [...marriages];
        },
        async createMarriage(_userId, _groupJid, firstJid, secondJid) {
            const busy = marriages.some((marriage) =>
                [
                    marriage.participantAJid,
                    marriage.participantBJid,
                ].some((jid) => jid === firstJid || jid === secondJid),
            );
            if (busy) return false;

            const [participantAJid, participantBJid] = [
                firstJid,
                secondJid,
            ].sort();
            marriages.push({ participantAJid, participantBJid });
            return true;
        },
        async deleteMarriageFor(_userId, _groupJid, participantJid) {
            const index = marriages.findIndex(
                (marriage) =>
                    marriage.participantAJid === participantJid ||
                    marriage.participantBJid === participantJid,
            );
            if (index < 0) return null;

            const [marriage] = marriages.splice(index, 1);
            return marriage.participantAJid === participantJid
                ? marriage.participantBJid
                : marriage.participantAJid;
        },
    };
}

describe("roleta", () => {
    it("só aceita número de câmara de 1 a 6", () => {
        expect(parseRoletaChoice(["1"])).toBe(1);
        expect(parseRoletaChoice(["3"])).toBe(3);
        expect(parseRoletaChoice(["6"])).toBe(6);
        // Sem número, fora do intervalo ou inválido: null, e o comando
        // responde com a instrução em vez de ficar em silêncio.
        expect(parseRoletaChoice([])).toBeNull();
        expect(parseRoletaChoice(["7"])).toBeNull();
        expect(parseRoletaChoice(["0"])).toBeNull();
        expect(parseRoletaChoice(["-1"])).toBeNull();
        expect(parseRoletaChoice(["abc"])).toBeNull();
        expect(parseRoletaChoice(["3.5"])).toBeNull();
        expect(parseRoletaChoice(["3", "4"])).toBeNull();
    });

    it("instrução sem número usa o prefixo real", () => {
        expect(roletaUsageMessage("/")).toContain("câmara de 1 a 6");
        expect(roletaUsageMessage("/")).toContain("/roleta 3");
        expect(roletaUsageMessage(".")).toContain(".roleta 3");
    });

    it("bang só quando a bala está na câmara escolhida", () => {
        expect(spinRoleta(3, () => 3)).toBe(true);
        expect(spinRoleta(3, () => 1)).toBe(false);
        expect(spinRoleta(3, () => 6)).toBe(false);
        expect(spinRoleta(1, () => 1)).toBe(true);
    });

    it("mensagens das duas saídas mencionam quem jogou e a câmara", () => {
        expect(roletaMessage(ana, true, 3)).toContain("*BANG!*");
        expect(roletaMessage(ana, true, 3)).toContain("@5511111111111");
        expect(roletaMessage(ana, true, 3)).toContain("câmara 3");
        expect(roletaMessage(ana, false, 3)).toContain("*Clique!*");
        expect(roletaMessage(ana, false, 3)).toContain("câmara 3");
    });
});

describe("ship", () => {
    it("é determinístico e simétrico", () => {
        expect(shipPercentage(ana, bruno)).toBe(shipPercentage(bruno, ana));
        expect(shipPercentage(ana, bruno)).toBe(shipPercentage(ana, bruno));
        expect(shipPercentage(ana, bruno)).toBeGreaterThanOrEqual(0);
        expect(shipPercentage(ana, bruno)).toBeLessThanOrEqual(100);
    });

    it("frase acompanha a faixa da porcentagem", () => {
        expect(shipPhrase(95)).toContain("Tem química aí!");
        expect(shipPhrase(80)).toContain("tem futuro");
        expect(shipPhrase(60)).toContain("Pode dar certo");
        expect(shipPhrase(30)).toContain("amizade é forte");
        expect(shipPhrase(10)).toContain("só na amizade");
    });

    it("mensagem mostra o par e a porcentagem", () => {
        const { text, percentage } = shipMessage(ana, bruno);
        expect(text).toContain(`*${percentage}%*`);
        expect(text).toContain("@5511111111111 + @5522222222222");
    });

    it("mesma porcentagem nos dois sentidos, com LID e número misturados", () => {
        // Cenário do Henrique: quem manda chega com o número
        // (participantAlt) e quem é mencionado chega como LID. Sem
        // canonicalizar, Ana→Bruno e Bruno→Ana davam porcentagens
        // diferentes para o mesmo par.
        const anaLid = "111111111111111@lid";
        const brunoLid = "222222222222222@lid";
        const participants = [
            { id: anaLid, lid: anaLid, phoneNumber: ana },
            { id: brunoLid, lid: brunoLid, phoneNumber: bruno },
        ];

        // Ana manda /ship @bruno: remetente número, mencionado LID.
        const anaSends = shipPercentage(
            canonicalParticipantJid(ana, participants, [ana, anaLid]),
            canonicalParticipantJid(brunoLid, participants),
        );
        // Bruno manda /ship @ana: remetente número, mencionado LID.
        const brunoSends = shipPercentage(
            canonicalParticipantJid(bruno, participants, [bruno, brunoLid]),
            canonicalParticipantJid(anaLid, participants),
        );

        expect(anaSends).toBe(brunoSends);
        expect(anaSends).toBe(shipPercentage(ana, bruno));
        expect(canonicalParticipantJid(anaLid, participants)).toBe(ana);
        expect(canonicalParticipantJid(brunoLid, participants)).toBe(bruno);
        // Com duas menções em LID, em qualquer ordem, também canonicaliza.
        expect(
            shipPercentage(
                canonicalParticipantJid(brunoLid, participants),
                canonicalParticipantJid(anaLid, participants),
            ),
        ).toBe(anaSends);
    });
});

describe("bancos de verdade e desafio", () => {
    it("têm pelo menos 40 itens cada, sem repetição", () => {
        expect(VERDADE_QUESTIONS.length).toBeGreaterThanOrEqual(40);
        expect(DESAFIO_CHALLENGES.length).toBeGreaterThanOrEqual(40);
        expect(new Set(VERDADE_QUESTIONS).size).toBe(
            VERDADE_QUESTIONS.length,
        );
        expect(new Set(DESAFIO_CHALLENGES).size).toBe(
            DESAFIO_CHALLENGES.length,
        );
    });
});

describe("casamento", () => {
    beforeEach(() => {
        clearPendingProposals();
    });

    it("proposta aceita cria o casamento e aparece em /casais", async () => {
        const store = makeMarriageStore();

        const proposal = await proposeMarriage(
            store,
            userId,
            groupJid,
            ana,
            bruno,
            "/",
        );
        expect(proposal.text).toContain("*/aceito*");
        expect(proposal.text).toContain("*/recuso*");

        const accepted = await answerProposal(
            store,
            userId,
            groupJid,
            [bruno],
            true,
        );
        expect(accepted.text).toContain("*Casamento realizado!*");
        expect(store.marriages).toHaveLength(1);

        const couples = await listCouples(store, userId, groupJid, "/");
        expect(couples.text).toContain("*Casais do grupo*");
        expect(couples.mentions).toEqual(
            expect.arrayContaining([ana, bruno]),
        );
    });

    it("só quem recebeu o pedido pode responder", async () => {
        const store = makeMarriageStore();
        await proposeMarriage(store, userId, groupJid, ana, bruno, "/");

        const wrong = await answerProposal(
            store,
            userId,
            groupJid,
            [carla],
            true,
        );
        expect(wrong.text).toContain("nenhum pedido de casamento pendente");
        expect(store.marriages).toHaveLength(0);

        const refused = await answerProposal(
            store,
            userId,
            groupJid,
            [bruno],
            false,
        );
        expect(refused.text).toContain("recusou o pedido");
        expect(store.marriages).toHaveLength(0);
    });

    it("proposta expirada não pode ser aceita", async () => {
        const store = makeMarriageStore();
        const start = 1_000_000;

        await proposeMarriage(
            store,
            userId,
            groupJid,
            ana,
            bruno,
            "/",
            start,
        );

        const late = await answerProposal(
            store,
            userId,
            groupJid,
            [bruno],
            true,
            start + 5 * 60 * 1000 + 1,
        );
        expect(late.text).toContain("nenhum pedido de casamento pendente");
        expect(store.marriages).toHaveLength(0);
    });

    it("quem já está casado não pede nem recebe pedido", async () => {
        const store = makeMarriageStore();
        await store.createMarriage(userId, groupJid, ana, bruno);

        const proposerMarried = await proposeMarriage(
            store,
            userId,
            groupJid,
            ana,
            carla,
            "/",
        );
        expect(proposerMarried.text).toContain("você já está casado(a)");

        const targetMarried = await proposeMarriage(
            store,
            userId,
            groupJid,
            carla,
            bruno,
            "/",
        );
        expect(targetMarried.text).toContain("já está casado(a) com");
    });

    it("divórcio encerra o casamento e libera os dois", async () => {
        const store = makeMarriageStore();
        await store.createMarriage(userId, groupJid, ana, bruno);

        const divorced = await divorce(store, userId, groupJid, [ana]);
        expect(divorced.text).toContain("se divorciaram");
        expect(store.marriages).toHaveLength(0);

        const again = await divorce(store, userId, groupJid, [ana]);
        expect(again.text).toContain("não está casado(a)");

        const empty = await listCouples(store, userId, groupJid, "/");
        expect(empty.text).toContain("Ainda não há casais");
        expect(empty.text).toContain("/casar @membro");
    });
});

describe("vod", () => {
    const message = { key: { remoteJid: groupJid } } as WAMessage;

    function makeSock() {
        return {
            sendMessage: vi.fn(async () => undefined),
        } as unknown as WASocket & {
            sendMessage: ReturnType<typeof vi.fn>;
        };
    }

    beforeEach(() => {
        vi.clearAllMocks();
        clearPendingVodRounds();
    });

    afterEach(() => {
        clearPendingVodRounds();
    });

    it("só a pessoa escolhida pode clicar nos botões", async () => {
        const sock = makeSock();

        await startVodRound(sock, userId, groupJid, message, {
            mentionJid: ana,
            identityJids: [ana],
        });

        const call = sendButtonsMessage.mock.calls.at(-1) as unknown as [
            WASocket,
            string,
            {
                text: string;
                mentions?: string[];
                buttons: { id: string; displayText: string }[];
            },
        ];
        const { text, mentions, buttons } = call[2];
        expect(text).toContain("A garrafa girou e parou em");
        // A menção vai junto para o WhatsApp mostrar o nome, não @numero.
        expect(mentions).toEqual([ana]);
        expect(buttons.map((button) => button.displayText)).toEqual([
            "Verdade",
            "Desafio",
        ]);

        const verdadeButton = buttons.find(
            (button) => button.displayText === "Verdade",
        );
        if (!verdadeButton) throw new Error("Botão Verdade não encontrado.");

        // Clique de outra pessoa é ignorado e a rodada continua.
        await handleVodResponse(
            sock,
            userId,
            message,
            groupJid,
            [bruno],
            verdadeButton.id,
        );
        expect(sock.sendMessage).not.toHaveBeenCalled();

        // Clique da pessoa escolhida manda a pergunta mencionando-a.
        await handleVodResponse(
            sock,
            userId,
            message,
            groupJid,
            [ana],
            verdadeButton.id,
        );
        expect(sock.sendMessage).toHaveBeenCalledTimes(1);
        const sent = sock.sendMessage.mock.calls[0][1] as {
            text: string;
            mentions: string[];
        };
        expect(sent.text).toContain("*Verdade*");
        expect(sent.mentions).toEqual([ana]);
    });

    it("segunda rodada aguardando escolha é recusada", async () => {
        const sock = makeSock();
        const chosen = { mentionJid: ana, identityJids: [ana] };

        await expect(
            startVodRound(sock, userId, groupJid, message, chosen),
        ).resolves.toBe(true);
        await expect(
            startVodRound(sock, userId, groupJid, message, chosen),
        ).resolves.toBe(false);

        const texts = sock.sendMessage.mock.calls.map(
            (call: unknown[]) => (call[1] as { text: string }).text,
        );
        expect(texts.at(-1)).toContain("aguardando a escolha de");
    });
});
