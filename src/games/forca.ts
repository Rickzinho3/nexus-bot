import type { WASocket, WAMessage } from "@whiskeysockets/baileys";
import { addGamePoints } from "../database/ranking.js";
import {
    GAME_IN_PROGRESS_MESSAGE,
    tryStartActiveGame,
    type ActiveGameHandle,
} from "./active-game.js";
import {
    FORCA_WORDS,
    type ForcaDifficulty,
    type ForcaWord,
} from "./forca-words.js";
import { quickReplyButton, sendButtonsMessage } from "../utils/buttons.ts/buttons.js";

// Jogo da forca: a dificuldade da palavra é sorteada a cada partida
// (pools internos fácil/médio/difícil) e nunca é exibida. Os jogadores
// chutam digitando só a letra no grupo, sem comando, ou a palavra
// inteira para vencer na hora. Máximo de 6 erros.

export const FORCA_MAX_ERRORS = 6;
export const FORCA_INACTIVITY_MS = 90_000;

const DIFFICULTIES: ForcaDifficulty[] = ["facil", "medio", "dificil"];

// Desenho da forca nos 7 estágios (0 a 6 erros): cabeça, tronco,
// braço, braços, perna e pernas.
const FORCA_DRAWINGS: string[] = [
    [
        "  +---+",
        "  |   |",
        "      |",
        "      |",
        "      |",
        "      |",
        "=========",
    ].join("\n"),
    [
        "  +---+",
        "  |   |",
        "  O   |",
        "      |",
        "      |",
        "      |",
        "=========",
    ].join("\n"),
    [
        "  +---+",
        "  |   |",
        "  O   |",
        "  |   |",
        "      |",
        "      |",
        "=========",
    ].join("\n"),
    [
        "  +---+",
        "  |   |",
        "  O   |",
        " /|   |",
        "      |",
        "      |",
        "=========",
    ].join("\n"),
    [
        "  +---+",
        "  |   |",
        "  O   |",
        " /|\\  |",
        "      |",
        "      |",
        "=========",
    ].join("\n"),
    [
        "  +---+",
        "  |   |",
        "  O   |",
        " /|\\  |",
        " /    |",
        "      |",
        "=========",
    ].join("\n"),
    [
        "  +---+",
        "  |   |",
        "  O   |",
        " /|\\  |",
        " / \\  |",
        "      |",
        "=========",
    ].join("\n"),
];

/** Remove acentos e baixa a caixa: "Árvore" e "ç" viram "arvore" e "c". */
export function normalizeForcaText(value: string): string {
    return value
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}

/** Pontos de quem completa a palavra, conforme os erros na vitória. */
export function getForcaPoints(errors: number): number {
    if (errors <= 1) return 4;
    if (errors <= 3) return 3;
    return 2;
}

function pickForcaWord(): ForcaWord {
    const difficulty =
        DIFFICULTIES[Math.floor(Math.random() * DIFFICULTIES.length)];
    const pool = FORCA_WORDS.filter(
        (entry) => entry.difficulty === difficulty,
    );

    return pool[Math.floor(Math.random() * pool.length)];
}

interface ForcaGame {
    entry: ForcaWord;
    active: boolean;
    /** Letras base já reveladas (sem acento, minúsculas). */
    revealed: Set<string>;
    /** Letras base erradas, na ordem dos chutes. */
    wrongLetters: string[];
    errors: number;
    lock?: ActiveGameHandle;
    timeout?: ReturnType<typeof setTimeout>;
}

const activeGames = new Map<string, ForcaGame>();

function getGameKey(userId: string, jid: string): string {
    return `${userId}:${jid}`;
}

function finishForcaGame(gameKey: string, game: ForcaGame): void {
    game.active = false;

    if (activeGames.get(gameKey) === game) {
        activeGames.delete(gameKey);
    }

    if (game.timeout) {
        clearTimeout(game.timeout);
    }

    game.lock?.release();
}

function isWordComplete(game: ForcaGame): boolean {
    return [...game.entry.word].every((letter) =>
        game.revealed.has(normalizeForcaText(letter)),
    );
}

function formatForcaBoard(game: ForcaGame, showHint: boolean): string {
    // Letras reveladas aparecem na forma acentuada da palavra.
    const display = [...game.entry.word]
        .map((letter) =>
            game.revealed.has(normalizeForcaText(letter))
                ? letter.toUpperCase()
                : "_",
        )
        .join(" ");
    const wrong =
        game.wrongLetters.length > 0
            ? game.wrongLetters
                  .map((letter) => letter.toUpperCase())
                  .join(", ")
            : "nenhuma";

    const lines = [
        "🪢 *Jogo da Forca*",
        "",
        "```",
        FORCA_DRAWINGS[game.errors],
        "```",
        `🏷️ Categoria: *${game.entry.category}*`,
        "🔤 Palavra: `" + display + "`",
        `❌ Letras erradas: ${wrong}`,
        `💀 Erros: ${game.errors}/${FORCA_MAX_ERRORS}`,
    ];

    if (showHint) {
        lines.push(
            "",
            "Digite uma letra no grupo para chutar — ou a palavra " +
                "inteira, se já souber!",
        );
    }

    return lines.join("\n");
}

function scheduleInactivityTimeout(
    sock: WASocket,
    gameKey: string,
    jid: string,
    game: ForcaGame,
): void {
    if (game.timeout) {
        clearTimeout(game.timeout);
    }

    // 90 segundos sem chute de letra válido encerram a partida.
    game.timeout = setTimeout(async () => {
        if (!game.active || activeGames.get(gameKey) !== game) {
            return;
        }

        finishForcaGame(gameKey, game);

        try {
            await sock.sendMessage(jid, {
                text:
                    formatForcaBoard(game, false) +
                    "\n\n⏰ *Tempo esgotado!*\n\n" +
                    `A palavra era *${game.entry.word.toUpperCase()}*.\n` +
                    "Ninguém ganhou pontos.",
            });
        } catch (error) {
            console.error("[FORCA] Erro ao encerrar partida:", error);
        }
    }, FORCA_INACTIVITY_MS);
}

export async function startForcaGame(
    sock: WASocket,
    userId: string,
    jid: string,
    message: WAMessage,
): Promise<void> {
    const gameKey = getGameKey(userId, jid);
    const entry = pickForcaWord();

    const game: ForcaGame = {
        entry,
        active: true,
        revealed: new Set(),
        wrongLetters: [],
        errors: 0,
    };

    // Registra na trava compartilhada antes de enviar o tabuleiro;
    // o /stop encerra a partida por este callback, sem pontos.
    const lock = tryStartActiveGame(userId, jid, "forca", () => {
        finishForcaGame(gameKey, game);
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
    scheduleInactivityTimeout(sock, gameKey, jid, game);

    try {
        await sock.sendMessage(
            jid,
            {
                text: formatForcaBoard(game, true),
            },
            { quoted: message },
        );
    } catch (error) {
        finishForcaGame(gameKey, game);
        throw error;
    }
}

async function winForcaGame(
    sock: WASocket,
    userId: string,
    message: WAMessage,
    jid: string,
    participantJid: string,
    participantName: string | null,
    gameKey: string,
    game: ForcaGame,
): Promise<void> {
    // Revela a palavra inteira no tabuleiro final.
    for (const letter of game.entry.word) {
        game.revealed.add(normalizeForcaText(letter));
    }

    const points = getForcaPoints(game.errors);
    finishForcaGame(gameKey, game);

    await addGamePoints(
        userId,
        jid,
        participantJid,
        points,
        participantName,
    );

    await sock.sendMessage(
        jid,
        {
            text:
                `\n\n*Parabéns, @${participantJid.split("@")[0]} 🎉*\n\n` +
                `Você acertou a palavra: *${game.entry.word.toUpperCase()}*\n` +
                `+${points} pontos`,
            mentions: [participantJid],
        },
        { quoted: message },
    );
    
    await sendButtonsMessage(sock, jid, {
        text:
            'Jogar novamente?',
        buttons: [quickReplyButton('forca_game', 'Nova rodada')],
    })
}

/**
 * Captura mensagens do grupo durante uma partida de forca: uma letra
 * só vira chute de letra e a palavra-alvo exata vence na hora.
 * Qualquer outra mensagem retorna false e segue o fluxo normal,
 * sem resposta nem penalidade.
 */
export async function handleForcaMessage(
    sock: WASocket,
    userId: string,
    message: WAMessage,
    jid: string,
    participantJid: string,
    text: string,
    participantName: string | null,
): Promise<boolean> {
    // Mensagens do próprio bot nunca são chutes.
    if (message.key.fromMe) {
        return false;
    }

    const gameKey = getGameKey(userId, jid);
    const game = activeGames.get(gameKey);

    if (!game || !game.active) {
        return false;
    }

    const normalized = normalizeForcaText(text);

    // Chute da palavra inteira, sem comando e sem diferenciar
    // maiúsculas nem acentos.
    if (normalized === normalizeForcaText(game.entry.word)) {
        await winForcaGame(
            sock,
            userId,
            message,
            jid,
            participantJid,
            participantName,
            gameKey,
            game,
        );

        return true;
    }

    // Só uma letra (com ou sem acento) vira chute de letra; o resto
    // é conversa normal e não gera resposta nem penalidade.
    if (!/^[a-z]$/.test(normalized) || text.trim().length !== 1) {
        return false;
    }

    const letter = normalized;

    // Letra repetida não perde vida nem reenvia o tabuleiro.
    if (game.revealed.has(letter) || game.wrongLetters.includes(letter)) {
        await sock.sendMessage(
            jid,
            {
                text: `⚠️ A letra *${letter.toUpperCase()}* já foi chutada.`,
            },
            { quoted: message },
        );

        return true;
    }

    // Chute válido: reinicia o timer de inatividade.
    scheduleInactivityTimeout(sock, gameKey, jid, game);

    const wordLetters = [...game.entry.word].map((wordLetter) =>
        normalizeForcaText(wordLetter),
    );

    if (wordLetters.includes(letter)) {
        // Acerto revela todas as ocorrências, inclusive as acentuadas
        // (a revela á/à/â/ã, c revela ç).
        game.revealed.add(letter);

        if (isWordComplete(game)) {
            await winForcaGame(
                sock,
                userId,
                message,
                jid,
                participantJid,
                participantName,
                gameKey,
                game,
            );

            return true;
        }
    } else {
        game.wrongLetters.push(letter);
        game.errors++;

        // No sexto erro a partida encerra e a palavra é revelada.
        if (game.errors >= FORCA_MAX_ERRORS) {
            finishForcaGame(gameKey, game);

            await sock.sendMessage(
                jid,
                {
                    text:
                        formatForcaBoard(game, false) +
                        "\n\n💀 *Fim de jogo!*\n\n" +
                        `A palavra era *${game.entry.word.toUpperCase()}*.\n` +
                        "Ninguém ganhou pontos.",
                },
                { quoted: message },
            );

            await sendButtonsMessage(sock, jid, {
                text:
                    'Jogar novamente?',
                buttons: [quickReplyButton('forca_game', 'Nova rodada')],
            })

            return true;
        }
    }

    // A cada chute válido, um tabuleiro novo em mensagem nova.
    await sock.sendMessage(
        jid,
        {
            text: formatForcaBoard(game, true),
        },
        { quoted: message },
    );

    return true;
}
