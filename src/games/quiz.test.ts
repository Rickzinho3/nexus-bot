import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

const { addGamePoints, sendButtonsMessage } = vi.hoisted(() => ({
    addGamePoints: vi.fn(async () => undefined),
    sendButtonsMessage: vi.fn(async () => undefined),
}));

vi.mock("../database/ranking.js", () => ({ addGamePoints }));
vi.mock("../utils/buttons.ts/buttons.js", () => ({
    quickReplyButton: (id: string, displayText: string) => ({
        id,
        displayText,
    }),
    sendButtonsMessage,
}));

import { handleQuizResponse, startQuizGame } from "./quiz.js";
import { QUIZ_QUESTIONS } from "./quiz-questions.js";

const userId = "user-1";
const jid = "123@g.us";
const message = { key: { remoteJid: jid } } as WAMessage;

interface SentButton {
    id: string;
    displayText: string;
}

function makeSock() {
    return {
        sendMessage: vi.fn(async () => undefined),
    } as unknown as WASocket & {
        sendMessage: ReturnType<typeof vi.fn>;
    };
}

async function startAndGetButtons(sock: WASocket) {
    await startQuizGame(sock, userId, jid, message);

    const call = sendButtonsMessage.mock.calls.at(-1) as unknown as [
        WASocket,
        string,
        { text: string; buttons: SentButton[] },
    ];
    const { text, buttons } = call[2];
    const question = QUIZ_QUESTIONS.find((item) =>
        text.includes(item.question),
    );

    if (!question) {
        throw new Error("Pergunta enviada não encontrada no banco.");
    }

    const correctAnswer = question.options[question.correctIndex];
    const correctButton = buttons.find(
        (button) => button.displayText === correctAnswer,
    );
    const wrongButton = buttons.find(
        (button) => button.displayText !== correctAnswer,
    );

    if (!correctButton || !wrongButton) {
        throw new Error("Botões da partida não encontrados.");
    }

    return { text, buttons, correctAnswer, correctButton, wrongButton };
}

function sentTexts(sock: ReturnType<typeof makeSock>): string[] {
    return sock.sendMessage.mock.calls.map(
        (call: unknown[]) => (call[1] as { text: string }).text,
    );
}

describe("quiz", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("envia uma pergunta com 4 alternativas", async () => {
        const sock = makeSock();
        const { buttons } = await startAndGetButtons(sock);

        expect(buttons).toHaveLength(4);
        expect(
            buttons.every((button) => button.id.startsWith("quiz:")),
        ).toBe(true);

        await vi.advanceTimersByTimeAsync(30_000);
    });

    it("cada participante só responde 1 vez", async () => {
        const sock = makeSock();
        const { correctButton, wrongButton } =
            await startAndGetButtons(sock);
        const participant = "5511999999999@s.whatsapp.net";

        await handleQuizResponse(
            sock,
            userId,
            message,
            jid,
            participant,
            wrongButton.id,
            "Ana",
        );
        // Segundo clique, mesmo na alternativa certa, é ignorado.
        await handleQuizResponse(
            sock,
            userId,
            message,
            jid,
            participant,
            correctButton.id,
            "Ana",
        );

        expect(addGamePoints).not.toHaveBeenCalled();
        expect(
            sentTexts(sock).filter((text) =>
                text.includes("Resposta incorreta"),
            ),
        ).toHaveLength(1);

        await vi.advanceTimersByTimeAsync(30_000);
    });

    it("acerto encerra a partida e concede 2 pontos", async () => {
        const sock = makeSock();
        const { correctButton } = await startAndGetButtons(sock);
        const participant = "5511999999999@s.whatsapp.net";

        await handleQuizResponse(
            sock,
            userId,
            message,
            jid,
            participant,
            correctButton.id,
            "Ana",
        );

        expect(addGamePoints).toHaveBeenCalledWith(
            userId,
            jid,
            participant,
            2,
            "Ana",
        );
        expect(
            sentTexts(sock).some((text) => text.includes("Parabéns")),
        ).toBe(true);

        await vi.advanceTimersByTimeAsync(30_000);
        expect(
            sentTexts(sock).some((text) =>
                text.includes("Tempo esgotado"),
            ),
        ).toBe(false);
    });

    it("dá dica aos 15s eliminando uma alternativa errada", async () => {
        const sock = makeSock();
        const { correctAnswer } = await startAndGetButtons(sock);

        await vi.advanceTimersByTimeAsync(15_000);

        const hint = sentTexts(sock).find((text) =>
            text.startsWith("Dica:"),
        );
        expect(hint).toBeDefined();
        expect(hint).toContain("está errada");
        expect(hint).not.toContain(`*${correctAnswer}*`);

        await vi.advanceTimersByTimeAsync(15_000);
    });

    it("ao esgotar os 30s, revela a resposta se ninguém acertar", async () => {
        const sock = makeSock();
        const { correctAnswer } = await startAndGetButtons(sock);

        await vi.advanceTimersByTimeAsync(30_000);

        expect(
            sentTexts(sock).some(
                (text) =>
                    text.includes("Tempo esgotado") &&
                    text.includes(`*${correctAnswer}*`),
            ),
        ).toBe(true);
        expect(addGamePoints).not.toHaveBeenCalled();
    });
});
