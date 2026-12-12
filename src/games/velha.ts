import { randomUUID } from "node:crypto";
import {
    jidNormalizedUser,
    type WAMessage,
    type WASocket,
} from "@whiskeysockets/baileys";
import { addGamePoints } from "../database/ranking.js";
import { getCommandPrefix } from "../database/settings.js";
import {
    canonicalParticipantJid,
    getBotJids,
    getMentionedJids,
    getSenderCandidates,
    type ParticipantIdentities,
} from "../fun/participants.js";
import {
    quickReplyButton,
    sendButtonsMessage,
} from "../utils/buttons.ts/buttons.js";
import randomNumber from "../utils/randomNumber.js";
import {
    GAME_IN_PROGRESS_MESSAGE,
    tryStartActiveGame,
    type ActiveGameHandle,
} from "./active-game.js";

/**
 * Jogo da velha entre dois membros do grupo.
 *
 * Quem é ❌ e quem é ⭕ é sorteado a cada partida e o ❌ começa. A
 * jogada é uma mensagem de texto puro só com o número da casa (1–9),
 * sem comando: só vale se for do participante da vez; qualquer outra
 * mensagem é ignorada em silêncio e segue o fluxo normal do grupo.
 *
 * Usa a trava compartilhada (active-game): uma partida de jogo por
 * grupo, /stop encerra sem pontos. Se o jogador da vez ficar 2 minutos
 * sem jogar, a partida expira sem pontos para a trava não ficar presa.
 */

export const VELHA_POINTS = 2;
export const VELHA_INACTIVITY_MS = 2 * 60 * 1000;

const REMATCH_EXPIRY_MS = 5 * 60 * 1000;

type VelhaSymbol = "❌" | "⭕";
type VelhaCell = VelhaSymbol | null;

const CELL_EMOJIS = [
    "1️⃣",
    "2️⃣",
    "3️⃣",
    "4️⃣",
    "5️⃣",
    "6️⃣",
    "7️⃣",
    "8️⃣",
    "9️⃣",
];

const WINNING_LINES: readonly (readonly [number, number, number])[] = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
];

export interface VelhaPlayer {
    /** JID canônico (número sempre que conhecido), usado nas menções. */
    mentionJid: string;
    /** Todas as identidades conhecidas (número e LID) para conferir a vez. */
    identityJids: string[];
}

interface VelhaGame {
    id: string;
    board: VelhaCell[];
    players: Record<VelhaSymbol, VelhaPlayer>;
    turn: VelhaSymbol;
    active: boolean;
    lock?: ActiveGameHandle;
    timeout?: ReturnType<typeof setTimeout>;
}

interface VelhaRematch {
    id: string;
    players: [VelhaPlayer, VelhaPlayer];
    expiresAt: number;
    timeout?: ReturnType<typeof setTimeout>;
}

const activeGames = new Map<string, VelhaGame>();
const pendingRematches = new Map<string, VelhaRematch>();

function getGameKey(userId: string, jid: string): string {
    return `${userId}:${jid}`;
}

function mention(jid: string): string {
    return `@${jid.split("@")[0]}`;
}

export function formatVelhaBoard(board: readonly VelhaCell[]): string {
    const cells = board.map((cell, index) => cell ?? CELL_EMOJIS[index]);

    return [
        cells.slice(0, 3).join(""),
        cells.slice(3, 6).join(""),
        cells.slice(6, 9).join(""),
    ].join("\n");
}

/** Símbolo vencedor do tabuleiro, ou null se ninguém fechou uma linha. */
export function getVelhaWinner(
    board: readonly VelhaCell[],
): VelhaSymbol | null {
    for (const [a, b, c] of WINNING_LINES) {
        if (board[a] && board[a] === board[b] && board[a] === board[c]) {
            return board[a];
        }
    }

    return null;
}

function initialMessage(game: VelhaGame): string {
    const x = game.players["❌"];
    const o = game.players["⭕"];

    return (
        "JOGO DA VELHA\n" +
        `❌ ${mention(x.mentionJid)} ⭕ ${mention(o.mentionJid)}\n\n` +
        `${formatVelhaBoard(game.board)}\n\n` +
        `Vez de ❌ ${mention(x.mentionJid)}: mande o número da casa.`
    );
}

function turnMessage(game: VelhaGame): string {
    const player = game.players[game.turn];

    return (
        `${formatVelhaBoard(game.board)}\n\n` +
        `Vez de ${game.turn} ${mention(player.mentionJid)}`
    );
}

function finishVelhaGame(gameKey: string, game: VelhaGame): void {
    game.active = false;

    if (activeGames.get(gameKey) === game) {
        activeGames.delete(gameKey);
    }

    if (game.timeout) {
        clearTimeout(game.timeout);
    }

    game.lock?.release();
}

function scheduleInactivityTimeout(
    sock: WASocket,
    gameKey: string,
    jid: string,
    game: VelhaGame,
): void {
    if (game.timeout) {
        clearTimeout(game.timeout);
    }

    // 2 minutos sem jogada do participante da vez encerram a partida
    // sem pontos, para a trava compartilhada não ficar presa.
    game.timeout = setTimeout(async () => {
        if (!game.active || activeGames.get(gameKey) !== game) {
            return;
        }

        const player = game.players[game.turn];
        finishVelhaGame(gameKey, game);

        try {
            await sock.sendMessage(jid, {
                text:
                    `${formatVelhaBoard(game.board)}\n\n` +
                    "⏰ *Tempo esgotado!*\n\n" +
                    `${mention(player.mentionJid)} não jogou a tempo. ` +
                    "Partida encerrada, ninguém ganhou pontos.",
                mentions: [player.mentionJid],
            });
        } catch (error) {
            console.error("[VELHA] Erro ao encerrar partida:", error);
        }
    }, VELHA_INACTIVITY_MS);
}

function buildPlayer(
    canonicalJid: string,
    participants: ParticipantIdentities[],
    aliases: string[] = [],
): VelhaPlayer {
    const identityJids = new Set<string>([
        canonicalJid,
        ...aliases.map((jid) => jidNormalizedUser(jid)).filter(Boolean),
    ]);

    for (const participant of participants) {
        const identities = [
            participant.phoneNumber,
            participant.id,
            participant.lid,
        ]
            .filter((identity): identity is string => !!identity)
            .map((identity) => jidNormalizedUser(identity));

        if (identities.some((identity) => identityJids.has(identity))) {
            for (const identity of identities) {
                identityJids.add(identity);
            }
        }
    }

    return {
        mentionJid: canonicalJid,
        identityJids: [...identityJids],
    };
}

async function getParticipants(
    sock: WASocket,
    jid: string,
): Promise<ParticipantIdentities[]> {
    if (!jid.endsWith("@g.us")) {
        return [];
    }

    try {
        return (await sock.groupMetadata(jid)).participants;
    } catch {
        return [];
    }
}

/**
 * Inicia a partida entre os dois jogadores já resolvidos, sorteando
 * quem é ❌ e quem é ⭕. Retorna false se a trava estiver ocupada por
 * outra partida de jogo (a mensagem de bloqueio já foi enviada).
 */
async function startVelhaMatch(
    sock: WASocket,
    userId: string,
    jid: string,
    message: WAMessage,
    players: [VelhaPlayer, VelhaPlayer],
): Promise<boolean> {
    const gameKey = getGameKey(userId, jid);

    // Sorteio: o ❌ começa, então quem cai no ❌ joga primeiro.
    const xIndex = randomNumber(0, 1);
    const game: VelhaGame = {
        id: randomUUID(),
        board: Array<VelhaCell>(9).fill(null),
        players: {
            "❌": players[xIndex],
            "⭕": players[1 - xIndex],
        },
        turn: "❌",
        active: true,
    };

    const lock = tryStartActiveGame(userId, jid, "velha", () => {
        finishVelhaGame(gameKey, game);
    });

    if (!lock) {
        await sock.sendMessage(
            jid,
            { text: GAME_IN_PROGRESS_MESSAGE },
            { quoted: message },
        );

        return false;
    }

    game.lock = lock;
    activeGames.set(gameKey, game);
    scheduleInactivityTimeout(sock, gameKey, jid, game);

    try {
        await sock.sendMessage(
            jid,
            {
                text: initialMessage(game),
                mentions: [
                    game.players["❌"].mentionJid,
                    game.players["⭕"].mentionJid,
                ],
            },
            { quoted: message },
        );
    } catch (error) {
        finishVelhaGame(gameKey, game);
        throw error;
    }

    return true;
}

export async function startVelhaGame(
    sock: WASocket,
    userId: string,
    jid: string,
    message: WAMessage,
): Promise<void> {
    const mentions = getMentionedJids(message);

    if (mentions.length === 0) {
        const prefix = await getCommandPrefix(userId);
        await sock.sendMessage(
            jid,
            {
                text:
                    "❌ Mencione alguém para jogar o jogo da velha.\n\n" +
                    `Exemplo: ${prefix}velha @membro`,
            },
            { quoted: message },
        );
        return;
    }

    const senderCandidates = getSenderCandidates(message, sock);
    const senderJid = senderCandidates[0] ?? "";
    const targetJid = mentions[0];
    const participants = await getParticipants(sock, jid);

    // Canonicaliza os dois para o JID de número: quem manda pode vir
    // como número e quem é mencionado como LID (e o contrário).
    const challengerJid = canonicalParticipantJid(
        senderJid,
        participants,
        senderCandidates,
    );
    const opponentJid = canonicalParticipantJid(targetJid, participants);

    if (
        senderCandidates.includes(targetJid) ||
        challengerJid === opponentJid
    ) {
        await sock.sendMessage(
            jid,
            {
                text: "❌ Você não pode jogar contra si mesmo. Mencione outra pessoa.",
            },
            { quoted: message },
        );
        return;
    }

    const botJids = getBotJids(sock);
    const botCanonicalJids = botJids.map((botJid) =>
        canonicalParticipantJid(botJid, participants, botJids),
    );

    if (
        botJids.includes(targetJid) ||
        botCanonicalJids.includes(opponentJid)
    ) {
        await sock.sendMessage(
            jid,
            {
                text: "🤖 Eu agradeço, mas sou só um bot! Mencione outra pessoa.",
            },
            { quoted: message },
        );
        return;
    }

    const challenger = buildPlayer(
        challengerJid,
        participants,
        senderCandidates,
    );
    const opponent = buildPlayer(opponentJid, participants, [targetJid]);

    await startVelhaMatch(sock, userId, jid, message, [
        challenger,
        opponent,
    ]);
}

function offerRematch(
    gameKey: string,
    players: [VelhaPlayer, VelhaPlayer],
): VelhaRematch {
    const existing = pendingRematches.get(gameKey);
    if (existing?.timeout) {
        clearTimeout(existing.timeout);
    }

    const rematch: VelhaRematch = {
        id: randomUUID(),
        players,
        expiresAt: Date.now() + REMATCH_EXPIRY_MS,
    };

    rematch.timeout = setTimeout(() => {
        if (pendingRematches.get(gameKey) === rematch) {
            pendingRematches.delete(gameKey);
        }
    }, REMATCH_EXPIRY_MS);

    pendingRematches.set(gameKey, rematch);
    return rematch;
}

async function sendPlayAgain(
    sock: WASocket,
    gameKey: string,
    jid: string,
    game: VelhaGame,
): Promise<void> {
    const rematch = offerRematch(gameKey, [
        game.players["❌"],
        game.players["⭕"],
    ]);

    await sendButtonsMessage(sock, jid, {
        text: "Jogar novamente?",
        buttons: [
            quickReplyButton(`velha:again:${rematch.id}`, "Nova rodada"),
        ],
    });
}

function isPlayer(
    player: VelhaPlayer,
    participantJids: string[],
): boolean {
    return participantJids.some((jid) =>
        player.identityJids.includes(jidNormalizedUser(jid)),
    );
}

/**
 * Clique no botão "Nova rodada" do fim da partida: reinicia entre os
 * mesmos dois jogadores, com novo sorteio de ❌/⭕. Só um dos dois pode
 * clicar; clique de terceiro é ignorado em silêncio, como nos jogos.
 * Se outro jogo tiver começado no meio tempo, a trava recusa e a
 * oferta continua valendo até expirar.
 */
export async function handleVelhaPlayAgain(
    sock: WASocket,
    userId: string,
    message: WAMessage,
    jid: string,
    participantJids: string[],
    buttonId: string,
): Promise<boolean> {
    const [prefix, action, rematchId] = buttonId.split(":");

    if (prefix !== "velha" || action !== "again" || !rematchId) {
        return false;
    }

    const gameKey = getGameKey(userId, jid);
    const rematch = pendingRematches.get(gameKey);

    if (!rematch || rematch.id !== rematchId) {
        return true;
    }

    if (rematch.expiresAt <= Date.now()) {
        if (rematch.timeout) {
            clearTimeout(rematch.timeout);
        }
        pendingRematches.delete(gameKey);
        return true;
    }

    if (!rematch.players.some((player) => isPlayer(player, participantJids))) {
        return true;
    }

    const started = await startVelhaMatch(
        sock,
        userId,
        jid,
        message,
        rematch.players,
    );

    if (started) {
        if (rematch.timeout) {
            clearTimeout(rematch.timeout);
        }
        if (pendingRematches.get(gameKey) === rematch) {
            pendingRematches.delete(gameKey);
        }
    }

    return true;
}

/**
 * Captura a jogada: mensagem de texto puro só com o número da casa
 * (1–9), sem comando. Só vale se for do participante da vez; mensagem
 * de qualquer outra pessoa ou texto que não seja casa retorna false e
 * segue o fluxo normal, sem resposta nem penalidade.
 */
export async function handleVelhaMessage(
    sock: WASocket,
    userId: string,
    message: WAMessage,
    jid: string,
    participantJids: string[],
    text: string,
    participantName: string | null,
): Promise<boolean> {
    const gameKey = getGameKey(userId, jid);
    const game = activeGames.get(gameKey);

    if (!game || !game.active) {
        return false;
    }

    const trimmed = text.trim();
    if (!/^[1-9]$/.test(trimmed)) {
        return false;
    }

    const player = game.players[game.turn];

    // Fora da vez (o outro jogador ou um terceiro): ignora em silêncio.
    if (!isPlayer(player, participantJids)) {
        return false;
    }

    const cell = Number(trimmed) - 1;

    if (game.board[cell]) {
        await sock.sendMessage(
            jid,
            {
                text: `⚠️ A casa ${trimmed} já está ocupada. Escolha outra casa.`,
            },
            { quoted: message },
        );

        return true;
    }

    game.board[cell] = game.turn;

    const winner = getVelhaWinner(game.board);

    if (winner) {
        const winnerPlayer = game.players[winner];
        finishVelhaGame(gameKey, game);

        try {
            await addGamePoints(
                userId,
                jid,
                winnerPlayer.mentionJid,
                VELHA_POINTS,
                participantName,
            );
        } catch (error) {
            console.error("[VELHA] Erro ao registrar pontos:", error);
        }

        await sock.sendMessage(
            jid,
            {
                text:
                    `${formatVelhaBoard(game.board)}\n\n` +
                    `🏆 ${winner} ${mention(winnerPlayer.mentionJid)} venceu o jogo da velha! 🎉\n` +
                    `+${VELHA_POINTS} pontos`,
                mentions: [winnerPlayer.mentionJid],
            },
            { quoted: message },
        );

        await sendPlayAgain(sock, gameKey, jid, game);

        return true;
    }

    if (game.board.every((cellValue) => cellValue !== null)) {
        finishVelhaGame(gameKey, game);

        await sock.sendMessage(
            jid,
            {
                text:
                    `${formatVelhaBoard(game.board)}\n\n` +
                    "🤝 *Empate!*\n\n" +
                    "Ninguém ganhou pontos.",
            },
            { quoted: message },
        );

        await sendPlayAgain(sock, gameKey, jid, game);

        return true;
    }

    game.turn = game.turn === "❌" ? "⭕" : "❌";
    scheduleInactivityTimeout(sock, gameKey, jid, game);

    const nextPlayer = game.players[game.turn];
    await sock.sendMessage(
        jid,
        {
            text: turnMessage(game),
            mentions: [nextPlayer.mentionJid],
        },
        { quoted: message },
    );

    return true;
}

/** Só para os testes: limpa partidas e ofertas de revanche em memória. */
export function clearVelhaGames(): void {
    for (const game of activeGames.values()) {
        if (game.timeout) {
            clearTimeout(game.timeout);
        }
        game.lock?.release();
    }
    activeGames.clear();

    for (const rematch of pendingRematches.values()) {
        if (rematch.timeout) {
            clearTimeout(rematch.timeout);
        }
    }
    pendingRematches.clear();
}
