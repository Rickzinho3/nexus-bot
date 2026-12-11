import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WASocket, WAMessage } from "@whiskeysockets/baileys";

vi.mock("../database/ranking.js", () => ({
    addGamePoints: vi.fn(async () => {}),
}));

import { addGamePoints } from "../database/ranking.js";
import { stopActiveGame } from "./active-game.js";
import { handleForcaMessage, startForcaGame } from "./forca.js";
import { FORCA_WORDS } from "./forca-words.js";

const userId = "user-1";
const jid = "120363000000000000@g.us";
const participant = "5511999999999@s.whatsapp.net";

const message = {
    key: {
        remoteJid: jid,
        fromMe: false,
        id: "msg-1",
        participant,
    },
    message: { conversation: ".forca" },
} as WAMessage;

const fromMeMessage = {
    key: {
        remoteJid: jid,
        fromMe: true,
        id: "msg-bot",
    },
    message: { conversation: "cavalo" },
} as WAMessage;

function makeSock() {
    return {
        sendMessage: vi.fn(async () => ({})),
    };
}

type SockMock = ReturnType<typeof makeSock>;

function sentTexts(sock: SockMock): string[] {
    return (
        sock.sendMessage.mock.calls as unknown as Array<
            [string, { text: string }, unknown?]
        >
    ).map((call) => call[1].text);
}

function lastText(sock: SockMock): string {
    const texts = sentTexts(sock);
    return texts[texts.length - 1];
}

function boardTexts(sock: SockMock): string[] {
    return sentTexts(sock).filter((text) =>
        text.includes("*Jogo da Forca*"),
    );
}

// O sorteio consome dois Math.random(): o pool de dificuldade e a
// palavra dentro do pool. [0, 0] sorteia "cavalo" (Animais, fácil),
// [0, 0.1] sorteia "maçã" e [0, 0.6] sorteia "árvore".
async function startGame(
    sock: SockMock,
    randomValues: number[] = [0, 0],
): Promise<void> {
    const random = vi.spyOn(Math, "random");

    for (const value of randomValues) {
        random.mockReturnValueOnce(value);
    }

    await startForcaGame(
        sock as unknown as WASocket,
        userId,
        jid,
        message,
    );

    random.mockRestore();
}

async function guess(
    sock: SockMock,
    text: string,
    guessMessage: WAMessage = message,
): Promise<boolean> {
    return handleForcaMessage(
        sock as unknown as WASocket,
        userId,
        guessMessage,
        jid,
        participant,
        text,
        "Ana",
    );
}

describe("forca-words", () => {
    it("tem 200 palavras únicas, sem espaços, hífens ou nomes próprios", () => {
        expect(FORCA_WORDS).toHaveLength(200);
        expect(new Set(FORCA_WORDS.map((entry) => entry.word)).size).toBe(
            200,
        );
        expect(
            FORCA_WORDS.every((entry) =>
                /^[a-zà-öø-ÿ]+$/.test(entry.word),
            ),
        ).toBe(true);
        expect(
            new Set(FORCA_WORDS.map((entry) => entry.category)).size,
        ).toBeGreaterThanOrEqual(8);

        for (const difficulty of ["facil", "medio", "dificil"]) {
            expect(
                FORCA_WORDS.some(
                    (entry) => entry.difficulty === difficulty,
                ),
            ).toBe(true);
        }
    });
});

describe("forca", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
    });

    afterEach(() => {
        stopActiveGame(userId, jid);
        vi.useRealTimers();
    });

    it("envia o tabuleiro inicial sem exibir a dificuldade", async () => {
        const sock = makeSock();
        await startGame(sock);

        const board = lastText(sock);
        expect(board).toContain("🪢 *Jogo da Forca*");
        expect(board).toContain("+---+");
        expect(board).toContain("Categoria: *Animais*");
        expect(board).toContain("`_ _ _ _ _ _`");
        expect(board).toContain("Letras erradas: nenhuma");
        expect(board).toContain("Erros: 0/6");
        expect(board.toLowerCase()).not.toContain("fácil");
        expect(board.toLowerCase()).not.toContain("médio");
        expect(board.toLowerCase()).not.toContain("difícil");
    });

    it("acerto revela todas as ocorrências e erro desenha o boneco", async () => {
        const sock = makeSock();
        await startGame(sock);

        expect(await guess(sock, "a")).toBe(true);
        expect(lastText(sock)).toContain("`_ A _ A _ _`");
        expect(lastText(sock)).toContain("Erros: 0/6");

        expect(await guess(sock, "x")).toBe(true);
        expect(lastText(sock)).toContain("Letras erradas: X");
        expect(lastText(sock)).toContain("Erros: 1/6");
        // Cabeça do boneco no primeiro erro.
        expect(lastText(sock)).toContain("O   |");
    });

    it("chutar a revela á/ã e chutar c revela ç", async () => {
        const sock = makeSock();
        await startGame(sock, [0, 0.1]); // maçã

        // Chute de letra acentuada vale como a letra base.
        expect(await guess(sock, "Á")).toBe(true);
        expect(lastText(sock)).toContain("`_ A _ Ã`");

        expect(await guess(sock, "c")).toBe(true);
        expect(lastText(sock)).toContain("`_ A Ç Ã`");

        expect(await guess(sock, "m")).toBe(true);
        expect(lastText(sock)).toContain("Parabéns, @5511999999999!");
        expect(lastText(sock)).toContain("*MAÇÃ*");
        expect(addGamePoints).toHaveBeenCalledWith(
            userId,
            jid,
            participant,
            4,
            "Ana",
        );
    });

    it("letra repetida avisa sem perder vida nem reenviar o tabuleiro", async () => {
        const sock = makeSock();
        await startGame(sock);

        await guess(sock, "a");
        const boardsAfterHit = boardTexts(sock).length;

        expect(await guess(sock, "á")).toBe(true);
        expect(lastText(sock)).toBe("⚠️ A letra *A* já foi chutada.");
        expect(boardTexts(sock)).toHaveLength(boardsAfterHit);

        await guess(sock, "x");
        expect(lastText(sock)).toContain("Erros: 1/6");

        expect(await guess(sock, "X")).toBe(true);
        expect(lastText(sock)).toBe("⚠️ A letra *X* já foi chutada.");

        // O erro repetido não contou de novo.
        await guess(sock, "c");
        expect(lastText(sock)).toContain("Erros: 1/6");
    });

    it.each([
        { errors: 0, points: 4 },
        { errors: 1, points: 4 },
        { errors: 2, points: 3 },
        { errors: 3, points: 3 },
        { errors: 4, points: 2 },
        { errors: 5, points: 2 },
    ])(
        "vitória pela última letra com $errors erros concede $points pontos",
        async ({ errors, points }) => {
            const sock = makeSock();
            await startGame(sock); // cavalo

            for (const letter of "bdefgh".slice(0, errors)) {
                await guess(sock, letter);
            }

            for (const letter of ["c", "a", "v", "l", "o"]) {
                await guess(sock, letter);
            }

            expect(lastText(sock)).toContain("Parabéns, @5511999999999!");
            expect(lastText(sock)).toContain(`+${points} pontos`);
            expect(addGamePoints).toHaveBeenCalledWith(
                userId,
                jid,
                participant,
                points,
                "Ana",
            );
        },
    );

    it("chutar a palavra inteira sem acento nem maiúsculas vence na hora", async () => {
        const sock = makeSock();
        await startGame(sock, [0, 0.6]); // árvore

        expect(await guess(sock, "ARVORE")).toBe(true);
        expect(lastText(sock)).toContain("Parabéns, @5511999999999!");
        expect(lastText(sock)).toContain("*ÁRVORE*");
        expect(addGamePoints).toHaveBeenCalledWith(
            userId,
            jid,
            participant,
            4,
            "Ana",
        );

        // A partida acabou: novas letras não são mais capturadas.
        expect(await guess(sock, "a")).toBe(false);
    });

    it("mensagem que não é a palavra não gera resposta nem penalidade", async () => {
        const sock = makeSock();
        await startGame(sock); // cavalo

        expect(await guess(sock, "banana")).toBe(false);
        expect(await guess(sock, "bom dia, pessoal!")).toBe(false);
        expect(sentTexts(sock)).toHaveLength(1);

        // Sem penalidade: o próximo chute segue com 0 erros.
        await guess(sock, "a");
        expect(lastText(sock)).toContain("Erros: 0/6");
    });

    it("mensagens do próprio bot nunca são chutes", async () => {
        const sock = makeSock();
        await startGame(sock); // cavalo

        expect(await guess(sock, "cavalo", fromMeMessage)).toBe(false);
        expect(await guess(sock, "c", fromMeMessage)).toBe(false);
        expect(sentTexts(sock)).toHaveLength(1);
        expect(addGamePoints).not.toHaveBeenCalled();
    });

    it("no sexto erro encerra, revela a palavra e não dá pontos", async () => {
        const sock = makeSock();
        await startGame(sock); // cavalo

        for (const letter of "bdefgh") {
            await guess(sock, letter);
        }

        expect(lastText(sock)).toContain("Erros: 6/6");
        expect(lastText(sock)).toContain("*Fim de jogo!*");
        expect(lastText(sock)).toContain("A palavra era *CAVALO*.");
        expect(addGamePoints).not.toHaveBeenCalled();

        // Com a trava liberada, uma nova partida pode começar.
        await startGame(sock);
        expect(lastText(sock)).toContain("Erros: 0/6");
    });

    it("encerra após 90s de inatividade e o chute válido reinicia o timer", async () => {
        const sock = makeSock();
        await startGame(sock); // cavalo

        await vi.advanceTimersByTimeAsync(89_000);
        expect(
            sentTexts(sock).some((text) =>
                text.includes("Tempo esgotado"),
            ),
        ).toBe(false);

        // Chute válido reinicia os 90 segundos.
        await guess(sock, "x");
        await vi.advanceTimersByTimeAsync(89_000);
        expect(
            sentTexts(sock).some((text) =>
                text.includes("Tempo esgotado"),
            ),
        ).toBe(false);

        await vi.advanceTimersByTimeAsync(1_000);
        expect(lastText(sock)).toContain("*Tempo esgotado!*");
        expect(lastText(sock)).toContain("A palavra era *CAVALO*.");
        expect(addGamePoints).not.toHaveBeenCalled();

        // Com a trava liberada, uma nova partida pode começar.
        await startGame(sock);
        expect(lastText(sock)).toContain("Erros: 0/6");
    });

    it("não inicia outra partida com uma já em andamento", async () => {
        const sock = makeSock();
        await startGame(sock);

        await startGame(sock);

        expect(lastText(sock)).toBe(
            "Já existe uma partida de jogo em andamento.",
        );
        expect(boardTexts(sock)).toHaveLength(1);

        // A partida original continua valendo.
        await guess(sock, "a");
        expect(lastText(sock)).toContain("`_ A _ A _ _`");
    });

    it("o /stop encerra a partida sem pontos e libera a trava", async () => {
        const sock = makeSock();
        await startGame(sock);

        expect(stopActiveGame(userId, jid)).toBe(true);

        await vi.advanceTimersByTimeAsync(90_000);
        expect(sentTexts(sock)).toHaveLength(1);
        expect(addGamePoints).not.toHaveBeenCalled();
        expect(await guess(sock, "a")).toBe(false);

        // Com a trava liberada, uma nova partida pode começar.
        await startGame(sock);
        expect(boardTexts(sock)).toHaveLength(2);
    });
});
