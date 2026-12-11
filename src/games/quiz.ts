import { randomUUID } from "node:crypto";
import type { WASocket, WAMessage } from "@whiskeysockets/baileys";
import {
    quickReplyButton,
    sendButtonsMessage,
} from "../utils/buttons.ts/buttons.js";
import randomNumber from "../utils/randomNumber.js";
import { addGamePoints } from "../database/ranking.js";
import { QUIZ_QUESTIONS } from "./quiz-questions.js";
import {
    GAME_IN_PROGRESS_MESSAGE,
    tryStartActiveGame,
    type ActiveGameHandle,
} from "./active-game.js";

const GAME_DURATION = 30_000;
const HINT_DELAY = 15_000;
const GAME_POINTS = 2;

interface QuizGame {
    id: string;
    question: string;
    options: string[];
    correctOptionIndex: number;
    correctAnswer: string;
    active: boolean;
    answered: Set<string>;
    lock?: ActiveGameHandle;
    hintTimeout?: ReturnType<typeof setTimeout>;
    timeout?: ReturnType<typeof setTimeout>;
}

const activeGames = new Map<string, QuizGame>();

function getGameKey(userId: string, jid: string): string {
    return `${userId}:${jid}`;
}

function shuffle<T>(array: T[]): T[] {
    const result = [...array];

    for (let i = result.length - 1; i > 0; i--) {
        const j = randomNumber(0, i);
        [result[i], result[j]] = [result[j], result[i]];
    }

    return result;
}

function clearGameTimers(game: QuizGame): void {
    if (game.hintTimeout) {
        clearTimeout(game.hintTimeout);
    }

    if (game.timeout) {
        clearTimeout(game.timeout);
    }
}

function finishQuizGame(gameKey: string, game: QuizGame): void {
    game.active = false;

    if (activeGames.get(gameKey) === game) {
        activeGames.delete(gameKey);
    }

    clearGameTimers(game);
    game.lock?.release();
}

function getQuizHint(game: QuizGame): string {
    const wrongOptions = game.options.filter(
        (_, index) => index !== game.correctOptionIndex,
    );
    const wrongOption =
        wrongOptions[randomNumber(0, wrongOptions.length - 1)];

    return `Dica: a alternativa *${wrongOption}* está errada.`;
}

export async function startQuizGame(
    sock: WASocket,
    userId: string,
    jid: string,
    message: WAMessage,
): Promise<void> {
    const gameKey = getGameKey(userId, jid);

    const question =
        QUIZ_QUESTIONS[randomNumber(0, QUIZ_QUESTIONS.length - 1)];
    const correctAnswer = question.options[question.correctIndex];
    const shuffledOptions = shuffle([...question.options]);
    const gameId = randomUUID();

    const game: QuizGame = {
        id: gameId,
        question: question.question,
        options: shuffledOptions,
        correctOptionIndex: shuffledOptions.indexOf(correctAnswer),
        correctAnswer,
        active: true,
        answered: new Set(),
    };

    const lock = tryStartActiveGame(userId, jid, "quiz", () => {
        finishQuizGame(gameKey, game);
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
                `🧠 *Quiz*\n\n${game.question}\n\n` +
                "O primeiro a acertar ganha a rodada.\n" +
                "Cada participante só pode responder 1 vez.\n" +
                `Valendo ${GAME_POINTS} pontos.`,
            buttons: shuffledOptions.map((option, index) =>
                quickReplyButton(`quiz:${gameId}:${index}`, option),
            ),
            quoted: message,
        });

        // Dica após 15 segundos.
        game.hintTimeout = setTimeout(async () => {
            if (!game.active || activeGames.get(gameKey) !== game) {
                return;
            }

            try {
                await sock.sendMessage(jid, {
                    text: getQuizHint(game),
                });
            } catch (error) {
                console.error("[QUIZ] Erro ao enviar dica:", error);
            }
        }, HINT_DELAY);

        // Encerramento automático após 30 segundos.
        game.timeout = setTimeout(async () => {
            if (!game.active || activeGames.get(gameKey) !== game) {
                return;
            }

            finishQuizGame(gameKey, game);

            try {
                await sock.sendMessage(jid, {
                    text:
                        "⏰ *Tempo esgotado!*\n\n" +
                        `A resposta era *${game.correctAnswer}*.\n\n` +
                        "Mais sorte na próxima rodada!",
                });

                await sendButtonsMessage(sock, jid, {
                    text:
                        'Jogar novamente?'        ,
                    buttons: [quickReplyButton('quiz_game', 'Nova rodada')],
                })
            } catch (error) {
                console.error("[QUIZ] Erro ao encerrar partida:", error);
            }
        }, GAME_DURATION);
    } catch (error) {
        finishQuizGame(gameKey, game);
        throw error;
    }
}

export async function handleQuizResponse(
    sock: WASocket,
    userId: string,
    message: WAMessage,
    jid: string,
    participantJid: string,
    buttonId: string,
    participantName: string | null,
): Promise<boolean> {
    const [prefix, gameId, optionIndexText] = buttonId.split(":");

    if (prefix !== "quiz" || !gameId || optionIndexText === undefined) {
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

    // Cada participante só pode responder 1 vez.
    if (game.answered.has(participantJid)) {
        return true;
    }

    game.answered.add(participantJid);

    // Resposta correta.
    if (optionIndex === game.correctOptionIndex) {
        finishQuizGame(gameKey, game);

        await addGamePoints(
            userId,
            jid,
            participantJid,
            GAME_POINTS,
            participantName,
        );

        await sock.sendMessage(jid, {
            text:
                `Parabéns, @${participantJid.split("@")[0]} 🎉\n\n` +
                `Você acertou a resposta: *${game.correctAnswer}*.` +
                `\n+${GAME_POINTS} pontos`,
            mentions: [participantJid],
        }, {
            quoted: message
        });

        await sendButtonsMessage(sock, jid, {
            text:
                'Jogar novamente?',
            buttons: [quickReplyButton('quiz_game', 'Nova rodada')],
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
