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

import { startFlagGame, handleFlagResponse } from "./flag.js";
import { startQuizGame, handleQuizResponse } from "./quiz.js";
import { QUIZ_QUESTIONS } from "./quiz-questions.js";
import { stopActiveGame } from "./active-game.js";
import stopCommand from "../commands/games/stop.js";

const userId = "user-1";
const BLOCKED_MESSAGE = "Já existe uma partida de jogo em andamento.";

let groupCounter = 0;

function nextGroup(): { jid: string; message: WAMessage } {
    groupCounter += 1;
    const jid = `grupo-${groupCounter}@g.us`;
    return { jid, message: { key: { remoteJid: jid } } as WAMessage };
}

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

function sentTexts(sock: ReturnType<typeof makeSock>): string[] {
    return sock.sendMessage.mock.calls.map(
        (call: unknown[]) => (call[1] as { text: string }).text,
    );
}

function lastButtons(): { text: string; buttons: SentButton[] } {
    const call = sendButtonsMessage.mock.calls.at(-1) as unknown as [
        WASocket,
        string,
        { text: string; buttons: SentButton[] },
    ];
    return call[2];
}

async function startQuiz(sock: WASocket, jid: string, message: WAMessage) {
    await startQuizGame(sock, userId, jid, message);
    const { text, buttons } = lastButtons();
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

    if (!correctButton) {
        throw new Error("Botão correto do quiz não encontrado.");
    }

    return { buttons, correctButton };
}

async function startFlag(sock: WASocket, jid: string, message: WAMessage) {
    await startFlagGame(sock, userId, jid, message);
    return lastButtons();
}

async function runStop(
    sock: WASocket,
    jid: string,
    message: WAMessage,
): Promise<void> {
    await stopCommand.execute({
        sock,
        userId,
        jid,
        message,
    } as Parameters<typeof stopCommand.execute>[0]);
}

describe("trava compartilhada de jogos + /stop", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("quiz em andamento bloqueia flag e outro quiz", async () => {
        const sock = makeSock();
        const { jid, message } = nextGroup();

        await startQuiz(sock, jid, message);
        const buttonCalls = sendButtonsMessage.mock.calls.length;

        await startFlagGame(sock, userId, jid, message);
        await startQuizGame(sock, userId, jid, message);

        expect(
            sentTexts(sock).filter((text) => text === BLOCKED_MESSAGE),
        ).toHaveLength(2);
        // Nenhuma partida nova foi iniciada (sem novos botões).
        expect(sendButtonsMessage.mock.calls.length).toBe(buttonCalls);

        stopActiveGame(userId, jid);
    });

    it("flag em andamento bloqueia quiz e outra flag", async () => {
        const sock = makeSock();
        const { jid, message } = nextGroup();

        await startFlag(sock, jid, message);
        const buttonCalls = sendButtonsMessage.mock.calls.length;

        await startQuizGame(sock, userId, jid, message);
        await startFlagGame(sock, userId, jid, message);

        expect(
            sentTexts(sock).filter((text) => text === BLOCKED_MESSAGE),
        ).toHaveLength(2);
        expect(sendButtonsMessage.mock.calls.length).toBe(buttonCalls);

        stopActiveGame(userId, jid);
    });

    it("após o timeout do quiz, outro jogo inicia normalmente", async () => {
        const sock = makeSock();
        const { jid, message } = nextGroup();

        await startQuiz(sock, jid, message);
        await vi.advanceTimersByTimeAsync(30_000);

        const { buttons } = await startFlag(sock, jid, message);
        expect(buttons).toHaveLength(4);
        expect(
            sentTexts(sock).filter((text) => text === BLOCKED_MESSAGE),
        ).toHaveLength(0);

        stopActiveGame(userId, jid);
    });

    it("após o acerto no quiz, outro jogo inicia normalmente", async () => {
        const sock = makeSock();
        const { jid, message } = nextGroup();

        const { correctButton } = await startQuiz(sock, jid, message);
        await handleQuizResponse(
            sock,
            userId,
            message,
            jid,
            "5511999999999@s.whatsapp.net",
            correctButton.id,
            "Ana",
        );
        expect(addGamePoints).toHaveBeenCalledTimes(1);

        const { buttons } = await startFlag(sock, jid, message);
        expect(buttons).toHaveLength(4);

        stopActiveGame(userId, jid);
    });

    it("após o acerto na flag, outro jogo inicia normalmente", async () => {
        const sock = makeSock();
        const { jid, message } = nextGroup();

        const { buttons } = await startFlag(sock, jid, message);

        // Tenta cada alternativa com um participante diferente até acertar.
        for (const [index, button] of buttons.entries()) {
            await handleFlagResponse(
                sock,
                userId,
                message,
                jid,
                `551199999990${index}@s.whatsapp.net`,
                button.id,
                "Ana",
            );
            if (addGamePoints.mock.calls.length > 0) {
                break;
            }
        }
        expect(addGamePoints).toHaveBeenCalledTimes(1);

        const quiz = await startQuiz(sock, jid, message);
        expect(quiz.buttons).toHaveLength(4);

        stopActiveGame(userId, jid);
    });

    it("/stop encerra o quiz sem pontos, sem dica/timeout depois, e libera", async () => {
        const sock = makeSock();
        const { jid, message } = nextGroup();

        await startQuiz(sock, jid, message);
        await runStop(sock, jid, message);

        expect(sentTexts(sock)).toContain(
            "🛑 Partida encerrada. Ninguém ganhou pontos.",
        );
        expect(addGamePoints).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(30_000);
        expect(
            sentTexts(sock).some(
                (text) =>
                    text.startsWith("Dica:") ||
                    text.includes("Tempo esgotado"),
            ),
        ).toBe(false);

        const { buttons } = await startFlag(sock, jid, message);
        expect(buttons).toHaveLength(4);

        stopActiveGame(userId, jid);
    });

    it("/stop encerra a flag sem pontos, sem dica/timeout depois, e libera", async () => {
        const sock = makeSock();
        const { jid, message } = nextGroup();

        await startFlag(sock, jid, message);
        await runStop(sock, jid, message);

        expect(sentTexts(sock)).toContain(
            "🛑 Partida encerrada. Ninguém ganhou pontos.",
        );
        expect(addGamePoints).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(30_000);
        expect(
            sentTexts(sock).some(
                (text) =>
                    text.startsWith("Dica:") ||
                    text.includes("Tempo esgotado"),
            ),
        ).toBe(false);

        const quiz = await startQuiz(sock, jid, message);
        expect(quiz.buttons).toHaveLength(4);

        stopActiveGame(userId, jid);
    });

    it("/stop sem partida avisa que não há partida em andamento", async () => {
        const sock = makeSock();
        const { jid, message } = nextGroup();

        await runStop(sock, jid, message);

        expect(sentTexts(sock)).toContain(
            "Não há nenhuma partida de jogo em andamento.",
        );
        expect(addGamePoints).not.toHaveBeenCalled();
    });
});
