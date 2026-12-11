
import { randomUUID } from "node:crypto";
import type { WASocket, WAMessage } from "@whiskeysockets/baileys";
import {
    quickReplyButton,
    sendButtonsMessage,
} from "../utils/buttons.ts/buttons.js";
import { gerarUnicosFisherYates } from "../utils/fisherYates.js";
import {
    getFlag,
    getFlagID,
    getFlagName,
    getFlagsLength,
    getFlagContinents
} from "../utils/flags.js";
import randomNumber from "../utils/randomNumber.js";
import { addGamePoints } from "../database/ranking.js";
import {
    GAME_IN_PROGRESS_MESSAGE,
    tryStartActiveGame,
    type ActiveGameHandle,
} from "./active-game.js";

const GAME_DURATION = 30_000;
const HINT_DELAY = 15_000;
const MAX_ATTEMPTS = 2;
const GAME_POINTS = 2;

interface FlagGame {
    id: string;
    correctCountryId: string;
    correctCountryName: string;
    correctCountryFlag: string;
    correctCountryContinents: string[];
    active: boolean;
    attempts: Map<string, number>;
    lock?: ActiveGameHandle;
    hintTimeout?: ReturnType<typeof setTimeout>;
    timeout?: ReturnType<typeof setTimeout>;
}

const activeGames = new Map<string, FlagGame>();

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

function clearGameTimers(game: FlagGame): void {
    if (game.hintTimeout) {
        clearTimeout(game.hintTimeout);
    }

    if (game.timeout) {
        clearTimeout(game.timeout);
    }
}

function finishFlagGame(gameKey: string, game: FlagGame): void {
    game.active = false;

    if (activeGames.get(gameKey) === game) {
        activeGames.delete(gameKey);
    }

    clearGameTimers(game);
    game.lock?.release();
}

function getCountryHint(continents: string[]): string {
    if (continents.length > 1) {
        return (
            `Dica: este país possui território em dois continentes: ` +
            `*${continents.join(" e ")}*.`
        );
    }

    return `Dica: fica no continente da *${continents[0]}*.`;
}

export async function startFlagGame(
    sock: WASocket,
    userId: string,
    jid: string,
    message: WAMessage,
): Promise<void> {
    const gameKey = getGameKey(userId, jid);

    const options = gerarUnicosFisherYates(4, 0, getFlagsLength());
    const correctIndex = randomNumber(0, options.length - 1);
    const correctOption = options[correctIndex];
    const gameId = randomUUID();

    const game: FlagGame = {
        id: gameId,
        correctCountryId: getFlagID(correctOption),
        correctCountryName: getFlagName(correctOption),
        correctCountryFlag: getFlag(correctOption),
        correctCountryContinents: getFlagContinents(correctOption),
        active: true,
        attempts: new Map(),
    };

    const lock = tryStartActiveGame(userId, jid, "flag", () => {
        finishFlagGame(gameKey, game);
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

    const shuffledOptions = shuffle(options);

    try {
        await sendButtonsMessage(sock, jid, {
            text:
                `A bandeira escolhida é: ${game.correctCountryFlag}\n\n` +
                "O primeiro a acertar ganha a rodada." +
                "\nAcertar com 1 tentativa restante dará apenas 1 ponto.",
            buttons: shuffledOptions.map((index) =>
                quickReplyButton(
                    `flag:${gameId}:${getFlagID(index)}`,
                    getFlagName(index),
                ),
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
                    text: getCountryHint(game.correctCountryContinents),
                });
            } catch (error) {
                console.error("[FLAG] Erro ao enviar dica:", error);
            }
        }, HINT_DELAY);

        // Encerramento automático após 30 segundos.
        game.timeout = setTimeout(async () => {
            if (!game.active || activeGames.get(gameKey) !== game) {
                return;
            }

            finishFlagGame(gameKey, game);

            try {
                await sock.sendMessage(jid, {
                    text:
                        "⏰ *Tempo esgotado!*\n\n" +
                        `A resposta era ${game.correctCountryFlag} ` +
                        `*${game.correctCountryName}*.\n\n` +
                        "Mais sorte na próxima rodada!",
                });

                await sendButtonsMessage(sock, jid, {
                    text:
                        'Jogar novamente?',
                    buttons: [quickReplyButton('flag_game', 'Nova rodada')],
                })
            } catch (error) {
                console.error("[FLAG] Erro ao encerrar partida:", error);
            }
        }, GAME_DURATION);
    } catch (error) {
        finishFlagGame(gameKey, game);
        throw error;
    }
}

export async function handleFlagResponse(
    sock: WASocket,
    userId: string,
    message: WAMessage,
    jid: string,
    participantJid: string,
    buttonId: string,
    participantName: string | null,
): Promise<boolean> {
    const [prefix, gameId, countryId] = buttonId.split(":");

    if (prefix !== "flag" || !gameId || !countryId) {
        return false;
    }

    const gameKey = getGameKey(userId, jid);
    const game = activeGames.get(gameKey);

    if (!game || !game.active || game.id !== gameId) {
        return true;
    }

    const attemptsUsed = game.attempts.get(participantJid) ?? 0;

    if (attemptsUsed >= MAX_ATTEMPTS) {
        return true;
    }

    // Resposta correta.
    if (countryId === game.correctCountryId) {
        finishFlagGame(gameKey, game);

        const finalPoints = attemptsUsed === 0 ? 2 : 1;

        await addGamePoints(
            userId,
            jid,
            participantJid,
            finalPoints,
            participantName,
        );

        await sock.sendMessage(jid, {
            text:
                `Parabéns, @${participantJid.split("@")[0]} 🎉\n\n` +
                `Você acertou a bandeira de *${game.correctCountryName}*.` +
                `\n+${finalPoints} ${finalPoints === 1 ? "ponto" : "pontos"}`,
            mentions: [participantJid],
        }, {
            quoted: message
        });

        await sendButtonsMessage(sock, jid, {
            text:
                'Jogar novamente?',
            buttons: [quickReplyButton('flag_game', 'Nova rodada')],
        })

        return true;
    }

    // Resposta incorreta.
    const newAttempts = attemptsUsed + 1;
    game.attempts.set(participantJid, newAttempts);

    const remainingAttempts = MAX_ATTEMPTS - newAttempts;

    const feedback =
        remainingAttempts > 0
            ? `❌ Resposta incorreta!\nVocê ainda tem *${remainingAttempts} tentativa*.`
            : "❌ Resposta incorreta!\nVocê esgotou suas *2 tentativas* nesta rodada.";

    await sock.sendMessage(jid, {
        text: `@${participantJid.split("@")[0]}, ${feedback}`,
        mentions: [participantJid],
    }, {
        quoted: message
    });

    return true;
}
