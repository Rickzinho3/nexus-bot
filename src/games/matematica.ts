import { randomUUID } from "node:crypto";
import type { WASocket, WAMessage } from "@whiskeysockets/baileys";
import {
    quickReplyButton,
    sendButtonsMessage,
} from "../utils/buttons.ts/buttons.js";
import randomNumber from "../utils/randomNumber.js";
import { addGamePoints } from "../database/ranking.js";
import {
    GAME_IN_PROGRESS_MESSAGE,
    tryStartActiveGame,
    type ActiveGameHandle,
} from "./active-game.js";

export type MatematicaLevel = "facil" | "medio" | "dificil";

export interface MatematicaChallenge {
    level: MatematicaLevel;
    expression: string;
    answer: number;
    options: number[];
    correctIndex: number;
}

export const MATEMATICA_LEVELS: Record<
    MatematicaLevel,
    { label: string; durationMs: number; points: number }
> = {
    facil: { label: "Fácil", durationMs: 20_000, points: 1 },
    medio: { label: "Médio", durationMs: 30_000, points: 2 },
    dificil: { label: "Difícil", durationMs: 45_000, points: 3 },
};

// Aceita o nível com ou sem acento e sem diferenciar maiúsculas:
// "fácil"/"facil", "MÉDIO"/"medio", "difícil"/"dificil".
export function parseMatematicaLevel(
    input: string | undefined,
): MatematicaLevel | null {
    if (!input) {
        return null;
    }

    const normalized = input
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();

    if (
        normalized === "facil" ||
        normalized === "medio" ||
        normalized === "dificil"
    ) {
        return normalized;
    }

    return null;
}

interface GeneratedExpression {
    expression: string;
    answer: number;
    // Resultado de um erro comum (ex.: ignorar a precedência ou os
    // parênteses), usado como alternativa errada plausível.
    commonMistake?: number;
}

function int(min: number, max: number): number {
    return randomNumber(min, max);
}

function pick<T>(items: T[]): T {
    return items[randomNumber(0, items.length - 1)];
}

function shuffle<T>(array: T[]): T[] {
    const result = [...array];

    for (let i = result.length - 1; i > 0; i--) {
        const j = randomNumber(0, i);
        [result[i], result[j]] = [result[j], result[i]];
    }

    return result;
}

// Fácil: uma operação só, com números pequenos.
const EASY_GENERATORS: Array<() => GeneratedExpression> = [
    () => {
        const a = int(2, 20);
        const b = int(2, 20);
        return { expression: `${a} + ${b}`, answer: a + b };
    },
    () => {
        const a = int(5, 30);
        const b = int(2, a);
        return { expression: `${a} − ${b}`, answer: a - b };
    },
    () => {
        const a = int(2, 9);
        const b = int(2, 9);
        return { expression: `${a} × ${b}`, answer: a * b };
    },
    () => {
        const divisor = int(2, 9);
        const quotient = int(2, 9);
        return {
            expression: `${divisor * quotient} ÷ ${divisor}`,
            answer: quotient,
        };
    },
];

// Médio: expressões com 2–3 operações, onde a ordem das operações
// importa; parênteses e quadrados aparecem às vezes.
const MEDIUM_GENERATORS: Array<() => GeneratedExpression> = [
    () => {
        const a = int(5, 30);
        const b = int(2, 9);
        const c = int(2, 9);
        return {
            expression: `${a} + ${b} × ${c}`,
            answer: a + b * c,
            commonMistake: (a + b) * c,
        };
    },
    () => {
        const a = int(3, 12);
        const b = int(3, 9);
        const c = int(2, Math.min(30, a * b - 1));
        return {
            expression: `${a} × ${b} − ${c}`,
            answer: a * b - c,
            commonMistake: a * (b - c),
        };
    },
    () => {
        const a = int(10, 30);
        const b = int(2, 9);
        const c = int(2, 9);
        return {
            expression: `(${a} − ${b}) × ${c}`,
            answer: (a - b) * c,
            commonMistake: a - b * c,
        };
    },
    () => {
        const divisor = int(2, 9);
        const quotient = int(3, 12);
        const sum = divisor * quotient;
        const a = int(3, sum - 3);
        const b = sum - a;
        return {
            expression: `(${a} + ${b}) ÷ ${divisor}`,
            answer: quotient,
        };
    },
    () => {
        const divisor = int(2, 9);
        const quotient = int(3, 12);
        const c = int(3, 25);
        return {
            expression: `${divisor * quotient} ÷ ${divisor} + ${c}`,
            answer: quotient + c,
        };
    },
    () => {
        const a = int(3, 12);
        const b = int(2, 30);
        return {
            expression: `${a}² − ${b}`,
            answer: a * a - b,
            commonMistake: 2 * a - b,
        };
    },
    () => {
        const a = int(3, 9);
        const b = int(2, 9);
        const c = int(2, 9);
        return {
            expression: `${a}² + ${b} × ${c}`,
            answer: a * a + b * c,
            commonMistake: (a * a + b) * c,
        };
    },
    () => {
        const a = int(2, 9);
        const b = int(2, 9);
        const c = int(2, 9);
        const d = int(2, 9);
        return {
            expression: `${a} × ${b} + ${c} × ${d}`,
            answer: a * b + c * d,
            commonMistake: (a * b + c) * d,
        };
    },
    () => {
        const a = int(5, 30);
        const divisor = int(2, 9);
        const quotient = int(2, 9);
        return {
            expression: `${a} + ${divisor * quotient} ÷ ${divisor}`,
            answer: a + quotient,
        };
    },
    () => {
        const a = int(10, 40);
        const b = int(2, 9);
        const c = int(2, 9);
        return {
            expression: `${a} − ${b} × ${c}`,
            answer: a - b * c,
            commonMistake: (a - b) * c,
        };
    },
];

// Difícil: expressões mais longas com parênteses, potências (² e ³
// pequenos) e raiz quadrada de quadrados perfeitos. Resultados
// intermediários podem ser negativos; o final é sempre inteiro.
const HARD_GENERATORS: Array<() => GeneratedExpression> = [
    () => {
        const a = int(3, 9);
        const b = int(3, 9);
        const c = int(10, 20);
        const d = int(2, 9);
        return {
            expression: `${a}² + ${b} × (${c} − ${d})`,
            answer: a * a + b * (c - d),
            commonMistake: a * a + b * c - d,
        };
    },
    () => {
        const root = int(6, 15);
        const a = int(4, 12);
        const b = int(4, 12);
        return {
            expression: `√${root * root} + ${a} × ${b}`,
            answer: root + a * b,
            commonMistake: (root + a) * b,
        };
    },
    () => {
        const divisor = int(2, 6);
        const quotient = int(4, 12);
        const sum = divisor * quotient;
        const a = int(3, sum - 3);
        const b = sum - a;
        const d = int(3, 9);
        const e = int(2, 20);
        return {
            expression: `(${a} + ${b}) ÷ ${divisor} × ${d} − ${e}`,
            answer: quotient * d - e,
        };
    },
    () => {
        const a = int(2, 5);
        const b = int(3, 12);
        const c = int(3, 12);
        return {
            expression: `${a}³ − ${b} × ${c}`,
            answer: a ** 3 - b * c,
            commonMistake: 3 * a - b * c,
        };
    },
    () => {
        const difference = int(2, 9);
        const b = int(2, 15);
        const a = b + difference;
        const c = int(3, 12);
        const d = int(3, 12);
        return {
            expression: `(${a} − ${b})² + ${c} × ${d}`,
            answer: difference * difference + c * d,
            commonMistake: 2 * difference + c * d,
        };
    },
    () => {
        const root = int(5, 12);
        const a = int(3, 9);
        const b = int(2, 8);
        return {
            expression: `√${root * root} × ${a} − ${b}²`,
            answer: root * a - b * b,
            commonMistake: root * a - 2 * b,
        };
    },
    () => {
        const a = int(3, 12);
        const b = int(4, 15);
        const c = int(4, 15);
        const d = int(2, 9);
        return {
            expression: `${a} × (${b} + ${c}) − ${d}²`,
            answer: a * (b + c) - d * d,
            commonMistake: a * b + c - d * d,
        };
    },
    () => {
        const a = int(5, 12);
        const divisor = int(2, 9);
        // Escolhe b para a divisão ser exata.
        const b = (a * a) % divisor + divisor * int(1, 3);
        const d = int(2, 9);
        const e = int(2, 9);
        return {
            expression: `(${a}² − ${b}) ÷ ${divisor} + ${d} × ${e}`,
            answer: (a * a - b) / divisor + d * e,
        };
    },
    () => {
        const a = int(2, 4);
        const root = int(4, 12);
        const b = int(3, 9);
        const c = int(3, 9);
        return {
            expression: `${a}³ + √${root * root} − ${b} × ${c}`,
            answer: a ** 3 + root - b * c,
            commonMistake: 3 * a + root - b * c,
        };
    },
    () => {
        const a = int(5, 20);
        const b = int(5, 20);
        const c = int(8, 20);
        const d = int(2, 7);
        const e = int(2, 9);
        return {
            expression: `(${a} + ${b}) × (${c} − ${d}) − ${e}²`,
            answer: (a + b) * (c - d) - e * e,
        };
    },
];

const GENERATORS: Record<
    MatematicaLevel,
    Array<() => GeneratedExpression>
> = {
    facil: EASY_GENERATORS,
    medio: MEDIUM_GENERATORS,
    dificil: HARD_GENERATORS,
};

function swapDigits(value: number): number | null {
    const digits = String(Math.abs(value));

    if (digits.length < 2) {
        return null;
    }

    const swapped = Number(digits.split("").reverse().join(""));

    if (!Number.isInteger(swapped) || swapped === Math.abs(value)) {
        return null;
    }

    return value < 0 ? -swapped : swapped;
}

function buildWrongOptions(
    level: MatematicaLevel,
    answer: number,
    commonMistake: number | undefined,
): number[] {
    const candidates: Array<number | null | undefined> = [
        commonMistake,
        swapDigits(answer),
        answer + 1,
        answer - 1,
        answer + 10,
        answer - 10,
        answer + 2,
        answer - 2,
        answer + int(3, 9),
        answer - int(3, 9),
    ];

    const wrong: number[] = [];

    for (const candidate of shuffle(candidates)) {
        if (wrong.length >= 3) {
            break;
        }

        if (
            candidate === null ||
            candidate === undefined ||
            !Number.isInteger(candidate) ||
            candidate === answer ||
            wrong.includes(candidate) ||
            // No fácil e no médio as alternativas não ficam negativas.
            (level !== "dificil" && candidate < 0)
        ) {
            continue;
        }

        wrong.push(candidate);
    }

    // Garante 3 alternativas mesmo se os candidatos acima falharem.
    let offset = 3;

    while (wrong.length < 3) {
        const candidate = answer + offset;

        if (!wrong.includes(candidate)) {
            wrong.push(candidate);
        }

        offset++;
    }

    return wrong;
}

export function generateMatematicaChallenge(
    level: MatematicaLevel,
): MatematicaChallenge {
    const generated = pick(GENERATORS[level])();
    const wrongOptions = buildWrongOptions(
        level,
        generated.answer,
        generated.commonMistake,
    );
    const options = shuffle([generated.answer, ...wrongOptions]);

    return {
        level,
        expression: generated.expression,
        answer: generated.answer,
        options,
        correctIndex: options.indexOf(generated.answer),
    };
}

interface MatematicaGame {
    id: string;
    level: MatematicaLevel;
    challenge: MatematicaChallenge;
    active: boolean;
    answered: Set<string>;
    lock?: ActiveGameHandle;
    hintTimeout?: ReturnType<typeof setTimeout>;
    timeout?: ReturnType<typeof setTimeout>;
}

const activeGames = new Map<string, MatematicaGame>();

function getGameKey(userId: string, jid: string): string {
    return `${userId}:${jid}`;
}

function clearGameTimers(game: MatematicaGame): void {
    if (game.hintTimeout) {
        clearTimeout(game.hintTimeout);
    }

    if (game.timeout) {
        clearTimeout(game.timeout);
    }
}

function finishMatematicaGame(gameKey: string, game: MatematicaGame): void {
    game.active = false;

    if (activeGames.get(gameKey) === game) {
        activeGames.delete(gameKey);
    }

    clearGameTimers(game);
    game.lock?.release();
}

function getMatematicaHint(game: MatematicaGame): string {
    const wrongOptions = game.challenge.options.filter(
        (_, index) => index !== game.challenge.correctIndex,
    );
    const wrongOption =
        wrongOptions[randomNumber(0, wrongOptions.length - 1)];

    return `Dica: a alternativa *${wrongOption}* está errada.`;
}

function pointsLabel(points: number): string {
    return points === 1 ? "ponto" : "pontos";
}

export async function startMatematicaGame(
    sock: WASocket,
    userId: string,
    jid: string,
    message: WAMessage,
    level: MatematicaLevel,
): Promise<void> {
    const gameKey = getGameKey(userId, jid);
    const config = MATEMATICA_LEVELS[level];
    const challenge = generateMatematicaChallenge(level);
    const gameId = randomUUID();

    const game: MatematicaGame = {
        id: gameId,
        level,
        challenge,
        active: true,
        answered: new Set(),
    };

    // Registra na trava compartilhada antes de enviar os botões;
    // o /stop encerra a partida por este callback, sem pontos.
    const lock = tryStartActiveGame(userId, jid, "matematica", () => {
        finishMatematicaGame(gameKey, game);
    });

    if (!lock) {
        await sock.sendMessage(
            jid,
            {
                text: GAME_IN_PROGRESS_MESSAGE,
            },
            { quoted: message },
        );

        return;
    }

    game.lock = lock;
    activeGames.set(gameKey, game);

    try {
        await sendButtonsMessage(sock, jid, {
            text:
                `🧮 *Matemática — ${config.label}*\n\n` +
                `Quanto é ${challenge.expression}?\n\n` +
                "O primeiro a acertar ganha a rodada.\n" +
                "Cada participante só pode responder 1 vez.\n" +
                `Valendo ${config.points} ${pointsLabel(config.points)}.`,
            buttons: challenge.options.map((option, index) =>
                quickReplyButton(
                    `matematica:${gameId}:${index}`,
                    String(option),
                ),
            ),
            quoted: message,
        });

        // A partida pode ter sido encerrada pelo /stop durante o envio.
        if (!game.active) {
            return;
        }

        // Dica na metade do tempo, eliminando uma alternativa errada.
        game.hintTimeout = setTimeout(async () => {
            if (!game.active || activeGames.get(gameKey) !== game) {
                return;
            }

            try {
                await sock.sendMessage(jid, {
                    text: getMatematicaHint(game),
                });
            } catch (error) {
                console.error("[MATEMATICA] Erro ao enviar dica:", error);
            }
        }, config.durationMs / 2);

        // Encerramento automático ao esgotar o tempo do nível.
        game.timeout = setTimeout(async () => {
            if (!game.active || activeGames.get(gameKey) !== game) {
                return;
            }

            finishMatematicaGame(gameKey, game);

            try {
                await sock.sendMessage(jid, {
                    text:
                        "⏰ *Tempo esgotado!*\n\n" +
                        `${challenge.expression} = *${challenge.answer}*.\n\n` +
                        "Mais sorte na próxima rodada!",
                });

                await sendButtonsMessage(sock, jid, {
                    text:
                        'Jogar novamente?',
                    buttons: [quickReplyButton('mtm_facil', 'Fácil'), quickReplyButton('mtm_medio', 'Médio'), quickReplyButton('mtm_dificil', 'Difícil')],
                })
            } catch (error) {
                console.error(
                    "[MATEMATICA] Erro ao encerrar partida:",
                    error,
                );
            }
        }, config.durationMs);
    } catch (error) {
        finishMatematicaGame(gameKey, game);
        throw error;
    }
}

export async function handleMatematicaResponse(
    sock: WASocket,
    userId: string,
    message: WAMessage,
    jid: string,
    participantJid: string,
    buttonId: string,
    participantName: string | null,
): Promise<boolean> {
    const [prefix, gameId, optionIndexText] = buttonId.split(":");

    if (prefix !== "matematica" || !gameId || optionIndexText === undefined) {
        return false;
    }

    const optionIndex = Number(optionIndexText);

    if (!Number.isInteger(optionIndex)) {
        return false;
    }

    const gameKey = getGameKey(userId, jid);
    const game = activeGames.get(gameKey);

    if (!game || !game.active || game.id !== gameId) {
        return true;
    }

    if (optionIndex < 0 || optionIndex >= game.challenge.options.length) {
        return true;
    }

    // Cada participante só pode responder 1 vez.
    if (game.answered.has(participantJid)) {
        return true;
    }

    game.answered.add(participantJid);

    const config = MATEMATICA_LEVELS[game.level];

    // Resposta correta: encerra a partida e concede os pontos do nível.
    if (optionIndex === game.challenge.correctIndex) {
        finishMatematicaGame(gameKey, game);

        await addGamePoints(
            userId,
            jid,
            participantJid,
            config.points,
            participantName,
        );

        await sock.sendMessage(jid, {
            text:
                `Parabéns, @${participantJid.split("@")[0]} 🎉\n\n` +
                `Você acertou: ${game.challenge.expression} = ` +
                `*${game.challenge.answer}*.` +
                `\n+${config.points} ${pointsLabel(config.points)}`,
            mentions: [participantJid],
        }, {
            quoted: message
        });

        await sendButtonsMessage(sock, jid, {
            text:
                'Jogar novamente?',
            buttons: [quickReplyButton('mtm_facil', 'Fácil'), quickReplyButton('mtm_medio', 'Médio'), quickReplyButton('mtm_dificil', 'Difícil')],
        })

        return true;
    }

    // Resposta incorreta.
    await sock.sendMessage(jid, {
        text:
            `@${participantJid.split("@")[0]}, ` +
            "❌ Resposta incorreta!\n" +
            "Você só pode responder *1 vez* nesta rodada.",
        mentions: [participantJid],
    }, {
        quoted: message
    });

    return true;
}
