
import { randomUUID } from "node:crypto";
import type { WASocket, WAMessage } from "@whiskeysockets/baileys";

import { quickReplyButton, sendButtonsMessage } from "../utils/buttons.ts/buttons.js";
import { gerarUnicosFisherYates } from "../utils/fisherYates.js";
import { getFlag, getFlagID, getFlagName, getFlagsLength } from "../utils/flags.js";
import randomNumber from "../utils/randomNumber.js";
import { addGamePoints } from "../database/ranking.js";

interface FlagGame {
    id: string;
    correctCountryId: string;
    correctCountryName: string;
    active: boolean;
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

export async function startFlagGame(
    sock: WASocket,
    userId: string,
    jid: string,
    message: WAMessage,
): Promise<void> {
    const gameKey = getGameKey(userId, jid);

    if (activeGames.has(gameKey)) {
        await sock.sendMessage(
            jid,
            { text: "Já existe uma partida da bandeira em andamento neste grupo." },
            { quoted: message },
        );
        return;
    }

    // Qautro alternativas: uma correta e duas incorretas.
    const options = gerarUnicosFisherYates(4, 0, getFlagsLength());

    const correctIndex = randomNumber(0, options.length - 1);
    const correctOption = options[correctIndex];

    const gameId = randomUUID();

    const game: FlagGame = {
        id: gameId,
        correctCountryId: getFlagID(correctOption),
        correctCountryName: getFlagName(correctOption),
        active: true,
    };

    activeGames.set(gameKey, game);

    const shuffledOptions = shuffle(options);

    try {
        await sendButtonsMessage(sock, jid, {
            text: `A bandeira é ${getFlag(correctOption)}.\n\nValendo 2 pontos! Qual é esse país?`,
            buttons: shuffledOptions.map((index) =>
                quickReplyButton(
                    `flag:${gameId}:${getFlagID(index)}`,
                    getFlagName(index),
                ),
            ),
            quoted: message,
        });
    } catch (error) {
        activeGames.delete(gameKey);
        throw error;
    }
}

export async function handleFlagResponse(
    sock: WASocket,
    userId: string,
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

    // Ignorar respostas de partidas encerradas ou botões antigos.
    if (!game || !game.active || game.id !== gameId) {
        return true;
    }

    // Resposta incorreta: a partida continua.
    if (countryId !== game.correctCountryId) {
        return true;
    }

    // Encerrar imediatamente para impedir dois vencedores.
    game.active = false;
    activeGames.delete(gameKey);

    await addGamePoints(
        userId,
        jid,
        participantJid,
        2,
        participantName,
    );

    await sock.sendMessage(jid, {
        text:
            `Parabéns, @${participantJid.split("@")[0]} 🎉\n\n` +
            `Você acertou a bandeira de *${game.correctCountryName}*.` +
            '\n+2 pontos',
        mentions: [participantJid],
    });

    return true;
}
