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

import { stopActiveGame } from "./active-game.js";
import {
    generateMatematicaChallenge,
    handleMatematicaResponse,
    parseMatematicaLevel,
    startMatematicaGame,
    type MatematicaLevel,
} from "./matematica.js";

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

// Avalia a expressão exibida (com ×, ÷, −, ², ³ e √) para conferir
// se o resultado gerado está correto.
function evaluateExpression(expression: string): number {
    const js = expression
        .replace(/√(\d+)/g, "Math.sqrt($1)")
        .replace(/²/g, "**2")
        .replace(/³/g, "**3")
        .replace(/×/g, "*")
        .replace(/÷/g, "/")
        .replace(/−/g, "-");
    const evaluate = new Function(`return (${js});`) as unknown as () => number;

    return evaluate();
}

function countOperators(expression: string): number {
    return (expression.match(/[+−×÷²³√]/g) ?? []).length;
}

async function startAndGetButtons(
    sock: WASocket,
    level: MatematicaLevel,
) {
    await startMatematicaGame(sock, userId, jid, message, level);

    const call = sendButtonsMessage.mock.calls.at(-1) as unknown as [
        WASocket,
        string,
        { text: string; buttons: SentButton[] },
    ];
    const { text, buttons } = call[2];
    const expression = text.match(/Quanto é (.+)\?/)?.[1];

    if (!expression) {
        throw new Error("Expressão enviada não encontrada.");
    }

    const answer = evaluateExpression(expression);
    const correctButton = buttons.find(
        (button) => Number(button.displayText) === answer,
    );
    const wrongButton = buttons.find(
        (button) => Number(button.displayText) !== answer,
    );

    if (!correctButton || !wrongButton) {
        throw new Error("Botões da partida não encontrados.");
    }

    return { text, buttons, expression, answer, correctButton, wrongButton };
}

function sentTexts(sock: ReturnType<typeof makeSock>): string[] {
    return sock.sendMessage.mock.calls.map(
        (call: unknown[]) => (call[1] as { text: string }).text,
    );
}

describe("parseMatematicaLevel", () => {
    it("aceita o nível com ou sem acento e sem diferenciar maiúsculas", () => {
        expect(parseMatematicaLevel("fácil")).toBe("facil");
        expect(parseMatematicaLevel("FACIL")).toBe("facil");
        expect(parseMatematicaLevel("médio")).toBe("medio");
        expect(parseMatematicaLevel("Medio")).toBe("medio");
        expect(parseMatematicaLevel("difícil")).toBe("dificil");
        expect(parseMatematicaLevel("DIFICIL")).toBe("dificil");
        expect(parseMatematicaLevel(undefined)).toBeNull();
        expect(parseMatematicaLevel("extremo")).toBeNull();
    });
});

describe("generateMatematicaChallenge", () => {
    const levels: MatematicaLevel[] = ["facil", "medio", "dificil"];

    it.each(levels)(
        "gera resultado correto e inteiro no nível %s",
        (level) => {
            for (let i = 0; i < 200; i++) {
                const challenge = generateMatematicaChallenge(level);

                expect(Number.isInteger(challenge.answer)).toBe(true);
                expect(evaluateExpression(challenge.expression)).toBe(
                    challenge.answer,
                );
                expect(challenge.options).toHaveLength(4);
                expect(new Set(challenge.options).size).toBe(4);
                expect(challenge.options[challenge.correctIndex]).toBe(
                    challenge.answer,
                );
                expect(
                    challenge.options.filter(
                        (option) => option === challenge.answer,
                    ),
                ).toHaveLength(1);
                expect(
                    challenge.options.every((option) =>
                        Number.isInteger(option),
                    ),
                ).toBe(true);
            }
        },
    );

    it("no fácil gera uma operação só, com resultado não negativo", () => {
        for (let i = 0; i < 200; i++) {
            const challenge = generateMatematicaChallenge("facil");

            expect(challenge.expression).toMatch(
                /^\d+ [+−×÷] \d+$/,
            );
            expect(challenge.answer).toBeGreaterThanOrEqual(0);
        }
    });

    it("no médio gera expressões com várias operações", () => {
        const expressions = Array.from({ length: 200 }, () =>
            generateMatematicaChallenge("medio"),
        );

        expect(
            expressions.every(
                (challenge) => countOperators(challenge.expression) >= 2,
            ),
        ).toBe(true);
        expect(
            expressions.some((challenge) =>
                challenge.expression.includes("("),
            ),
        ).toBe(true);
        expect(
            expressions.some((challenge) =>
                challenge.expression.includes("²"),
            ),
        ).toBe(true);
    });

    it("no difícil gera expressões com parênteses, potências e raiz", () => {
        const expressions = Array.from({ length: 200 }, () =>
            generateMatematicaChallenge("dificil"),
        );

        expect(
            expressions.every(
                (challenge) => countOperators(challenge.expression) >= 2,
            ),
        ).toBe(true);
        expect(
            expressions.some((challenge) =>
                challenge.expression.includes("("),
            ),
        ).toBe(true);
        expect(
            expressions.some((challenge) =>
                challenge.expression.includes("²"),
            ),
        ).toBe(true);
        expect(
            expressions.some((challenge) =>
                challenge.expression.includes("³"),
            ),
        ).toBe(true);
        expect(
            expressions.some((challenge) =>
                challenge.expression.includes("√"),
            ),
        ).toBe(true);
    });
});

describe("matematica", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
    });

    afterEach(() => {
        stopActiveGame(userId, jid);
        vi.useRealTimers();
    });

    it("envia um desafio médio com 4 alternativas", async () => {
        const sock = makeSock();
        const { text, buttons } = await startAndGetButtons(sock, "medio");

        expect(text).toContain("Matemática — Médio");
        expect(text).toContain("Valendo 2 pontos.");
        expect(buttons).toHaveLength(4);
        expect(
            buttons.every((button) =>
                button.id.startsWith("matematica:"),
            ),
        ).toBe(true);

        await vi.advanceTimersByTimeAsync(30_000);
    });

    it("não inicia outra partida com uma já em andamento", async () => {
        const sock = makeSock();
        await startAndGetButtons(sock, "facil");
        const buttonCalls = sendButtonsMessage.mock.calls.length;

        await startMatematicaGame(sock, userId, jid, message, "medio");

        expect(sendButtonsMessage.mock.calls).toHaveLength(buttonCalls);
        expect(sentTexts(sock)).toContain(
            "Já existe uma partida de jogo em andamento.",
        );

        await vi.advanceTimersByTimeAsync(20_000);
    });

    it("cada participante só responde 1 vez", async () => {
        const sock = makeSock();
        const { correctButton, wrongButton } = await startAndGetButtons(
            sock,
            "facil",
        );
        const participant = "5511999999999@s.whatsapp.net";

        await handleMatematicaResponse(
            sock,
            userId,
            message,
            jid,
            participant,
            wrongButton.id,
            "Ana",
        );
        // Segundo clique, mesmo na alternativa certa, é ignorado.
        await handleMatematicaResponse(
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

        await vi.advanceTimersByTimeAsync(20_000);
    });

    it("acerto no difícil encerra a partida e concede 3 pontos", async () => {
        const sock = makeSock();
        const { correctButton } = await startAndGetButtons(sock, "dificil");
        const participant = "5511999999999@s.whatsapp.net";

        await handleMatematicaResponse(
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
            3,
            "Ana",
        );
        expect(
            sentTexts(sock).some((text) => text.includes("Parabéns")),
        ).toBe(true);

        await vi.advanceTimersByTimeAsync(45_000);
        expect(
            sentTexts(sock).some((text) =>
                text.includes("Tempo esgotado"),
            ),
        ).toBe(false);
    });

    it("dá dica na metade do tempo eliminando uma alternativa errada", async () => {
        const sock = makeSock();
        const { answer } = await startAndGetButtons(sock, "facil");

        await vi.advanceTimersByTimeAsync(10_000);

        const hint = sentTexts(sock).find((text) =>
            text.startsWith("Dica:"),
        );
        expect(hint).toBeDefined();
        expect(hint).toContain("está errada");
        expect(hint).not.toContain(`*${answer}*`);

        await vi.advanceTimersByTimeAsync(10_000);
    });

    it("ao esgotar o tempo, revela a resposta se ninguém acertar", async () => {
        const sock = makeSock();
        const { expression, answer } = await startAndGetButtons(
            sock,
            "facil",
        );

        await vi.advanceTimersByTimeAsync(20_000);

        expect(
            sentTexts(sock).some(
                (text) =>
                    text.includes("Tempo esgotado") &&
                    text.includes(`${expression} = *${answer}*`),
            ),
        ).toBe(true);
        expect(addGamePoints).not.toHaveBeenCalled();
    });

    it("o /stop encerra a partida sem pontos e libera a trava", async () => {
        const sock = makeSock();
        await startAndGetButtons(sock, "medio");

        expect(stopActiveGame(userId, jid)).toBe(true);

        await vi.advanceTimersByTimeAsync(30_000);
        expect(sentTexts(sock)).toHaveLength(0);
        expect(addGamePoints).not.toHaveBeenCalled();

        // Com a trava liberada, uma nova partida pode começar.
        const { buttons } = await startAndGetButtons(sock, "facil");
        expect(buttons).toHaveLength(4);

        await vi.advanceTimersByTimeAsync(20_000);
    });
});
