import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

const { addGamePoints, sendButtonsMessage } = vi.hoisted(() => ({
    addGamePoints: vi.fn(async () => undefined),
    sendButtonsMessage: vi.fn(async () => undefined),
}));

vi.mock("../database/ranking.js", () => ({ addGamePoints }));
vi.mock("../database/settings.js", () => ({
    getCommandPrefix: vi.fn(async () => "/"),
}));
vi.mock("../utils/buttons.ts/buttons.js", () => ({
    quickReplyButton: (id: string, displayText: string) => ({
        id,
        displayText,
    }),
    sendButtonsMessage,
}));

import { stopActiveGame } from "./active-game.js";
import {
    clearVelhaGames,
    formatVelhaBoard,
    getVelhaWinner,
    handleVelhaMessage,
    handleVelhaPlayAgain,
    startVelhaGame,
    VELHA_INACTIVITY_MS,
} from "./velha.js";

const userId = "user-1";
const jid = "123@g.us";
const ana = "5511111111111@s.whatsapp.net";
const anaLid = "111111111111111@lid";
const bruno = "5522222222222@s.whatsapp.net";
const brunoLid = "222222222222222@lid";
const carla = "5533333333333@s.whatsapp.net";
const bot = "5599999999999@s.whatsapp.net";

function makeSock() {
    return {
        user: { id: bot },
        sendMessage: vi.fn(async () => undefined),
        groupMetadata: vi.fn(async () => ({
            participants: [
                { id: ana, lid: anaLid, phoneNumber: ana },
                { id: brunoLid, lid: brunoLid, phoneNumber: bruno },
                { id: carla, phoneNumber: carla },
                { id: bot, phoneNumber: bot },
            ],
        })),
    } as unknown as WASocket & {
        sendMessage: ReturnType<typeof vi.fn>;
        groupMetadata: ReturnType<typeof vi.fn>;
    };
}

function commandMessage(
    sender: string,
    mentioned?: string,
    senderAlt?: string,
): WAMessage {
    return {
        key: {
            remoteJid: jid,
            participant: sender,
            participantAlt: senderAlt,
        },
        pushName: "Ana",
        message: {
            extendedTextMessage: {
                text: "/velha",
                contextInfo: mentioned
                    ? { mentionedJid: [mentioned] }
                    : undefined,
            },
        },
    } as unknown as WAMessage;
}

function sentTexts(sock: ReturnType<typeof makeSock>): string[] {
    return sock.sendMessage.mock.calls.map(
        (call: unknown[]) => (call[1] as { text: string }).text,
    );
}

function lastSent(sock: ReturnType<typeof makeSock>) {
    const call = sock.sendMessage.mock.calls.at(-1) as unknown as [
        string,
        { text: string; mentions?: string[] },
    ];
    return call[1];
}

async function move(
    sock: WASocket,
    playerJids: string[],
    text: string,
    name = "Jogador",
): Promise<boolean> {
    return handleVelhaMessage(
        sock,
        userId,
        commandMessage(playerJids[0]),
        jid,
        playerJids,
        text,
        name,
    );
}

/** Inicia Ana (desafiante) x Bruno, com Ana caindo no ❌. */
async function startAnaX(sock: WASocket): Promise<void> {
    vi.spyOn(Math, "random").mockReturnValue(0);
    await startVelhaGame(sock, userId, jid, commandMessage(ana, brunoLid));
    vi.mocked(Math.random).mockRestore();
}

describe("velha", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
    });

    afterEach(() => {
        clearVelhaGames();
        stopActiveGame(userId, jid);
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it("mensagem inicial exata, com símbolos sorteados e menções reais", async () => {
        const sock = makeSock();
        await startAnaX(sock);

        expect(lastSent(sock).text).toBe(
            "JOGO DA VELHA\n" +
                "❌ @5511111111111 ⭕ @5522222222222\n\n" +
                "1️⃣2️⃣3️⃣\n4️⃣5️⃣6️⃣\n7️⃣8️⃣9️⃣\n\n" +
                "Vez de ❌ @5511111111111: mande o número da casa.",
        );
        expect(lastSent(sock).mentions).toEqual([ana, bruno]);
    });

    it("sorteio pode dar o ❌ para quem foi mencionado", async () => {
        const sock = makeSock();
        vi.spyOn(Math, "random").mockReturnValue(0.99);
        await startVelhaGame(
            sock,
            userId,
            jid,
            commandMessage(ana, brunoLid),
        );

        expect(lastSent(sock).text).toContain(
            "❌ @5522222222222 ⭕ @5511111111111",
        );
        expect(lastSent(sock).text).toContain(
            "Vez de ❌ @5522222222222: mande o número da casa.",
        );
    });

    it("sem menção, contra si mesmo e contra o bot não inicia", async () => {
        const sock = makeSock();

        await startVelhaGame(sock, userId, jid, commandMessage(ana));
        expect(lastSent(sock).text).toContain("Exemplo: /velha @membro");

        await startVelhaGame(sock, userId, jid, commandMessage(ana, anaLid));
        expect(lastSent(sock).text).toContain("contra si mesmo");

        await startVelhaGame(sock, userId, jid, commandMessage(ana, bot));
        expect(lastSent(sock).text).toContain("sou só um bot");
    });

    it("trava compartilhada bloqueia outro jogo e é liberada no /stop", async () => {
        const sock = makeSock();
        await startAnaX(sock);

        await startVelhaGame(
            sock,
            userId,
            jid,
            commandMessage(carla, ana),
        );
        expect(lastSent(sock).text).toBe(
            "Já existe uma partida de jogo em andamento.",
        );

        expect(stopActiveGame(userId, jid)).toBe(true);

        await startVelhaGame(
            sock,
            userId,
            jid,
            commandMessage(carla, ana),
        );
        expect(lastSent(sock).text).toContain("JOGO DA VELHA");
    });

    it("só o jogador da vez joga; resto é ignorado em silêncio", async () => {
        const sock = makeSock();
        await startAnaX(sock);
        const before = sock.sendMessage.mock.calls.length;

        // Outro jogador, terceiro e texto qualquer: nada acontece.
        expect(await move(sock, [bruno], "7")).toBe(false);
        expect(await move(sock, [carla], "7")).toBe(false);
        expect(await move(sock, [ana], "oi")).toBe(false);
        expect(await move(sock, [ana], "10")).toBe(false);
        expect(await move(sock, [ana], "/stop")).toBe(false);
        expect(sock.sendMessage.mock.calls.length).toBe(before);

        // Jogador da vez, identificado pelo LID, joga a casa 7.
        expect(await move(sock, [anaLid], " 7 ")).toBe(true);
        expect(lastSent(sock).text).toBe(
            "1️⃣2️⃣3️⃣\n4️⃣5️⃣6️⃣\n❌8️⃣9️⃣\n\n" +
                "Vez de ⭕ @5522222222222",
        );
        expect(lastSent(sock).mentions).toEqual([bruno]);

        // Bruno joga a casa 3, identificado pelo número.
        expect(await move(sock, [bruno], "3")).toBe(true);
        expect(lastSent(sock).text).toBe(
            "1️⃣2️⃣⭕\n4️⃣5️⃣6️⃣\n❌8️⃣9️⃣\n\n" +
                "Vez de ❌ @5511111111111",
        );
    });

    it("casa ocupada avisa curto e não passa a vez", async () => {
        const sock = makeSock();
        await startAnaX(sock);

        await move(sock, [ana], "7");
        expect(await move(sock, [bruno], "7")).toBe(true);
        expect(lastSent(sock).text).toBe(
            "⚠️ A casa 7 já está ocupada. Escolha outra casa.",
        );

        // Continua sendo a vez do Bruno.
        expect(await move(sock, [ana], "1")).toBe(false);
        expect(await move(sock, [bruno], "3")).toBe(true);
        expect(lastSent(sock).text).toContain("Vez de ❌");
    });

    it("vitória anuncia, dá 2 pontos só ao vencedor e libera a trava", async () => {
        const sock = makeSock();
        await startAnaX(sock);

        await move(sock, [ana], "1", "Ana");
        await move(sock, [bruno], "4", "Bruno");
        await move(sock, [ana], "2", "Ana");
        await move(sock, [bruno], "5", "Bruno");
        await move(sock, [ana], "3", "Ana");

        expect(lastSent(sock).text).toBe(
            "❌❌❌\n⭕⭕6️⃣\n7️⃣8️⃣9️⃣\n\n" +
                "🏆 ❌ @5511111111111 venceu o jogo da velha! 🎉\n" +
                "+2 pontos",
        );
        expect(lastSent(sock).mentions).toEqual([ana]);
        expect(addGamePoints).toHaveBeenCalledTimes(1);
        expect(addGamePoints).toHaveBeenCalledWith(
            userId,
            jid,
            ana,
            2,
            "Ana",
        );
        expect(sendButtonsMessage).toHaveBeenCalledWith(
            sock,
            jid,
            expect.objectContaining({ text: "Jogar novamente?" }),
        );

        // Trava liberada: outro jogo inicia.
        await startVelhaGame(sock, userId, jid, commandMessage(ana, bruno));
        expect(lastSent(sock).text).toContain("JOGO DA VELHA");
    });

    it("empate anuncia sem pontos", async () => {
        const sock = makeSock();
        await startAnaX(sock);

        const sequence: [string, string][] = [
            [ana, "1"],
            [bruno, "2"],
            [ana, "3"],
            [bruno, "5"],
            [ana, "4"],
            [bruno, "6"],
            [ana, "8"],
            [bruno, "7"],
            [ana, "9"],
        ];
        for (const [player, cell] of sequence) {
            await move(sock, [player], cell);
        }

        expect(lastSent(sock).text).toContain("🤝 *Empate!*");
        expect(lastSent(sock).text).toContain("Ninguém ganhou pontos.");
        expect(addGamePoints).not.toHaveBeenCalled();
    });

    it("detecta vitória em linhas, colunas e diagonais", () => {
        const lines: [number, number, number][] = [
            [0, 1, 2],
            [3, 4, 5],
            [6, 7, 8],
            [0, 3, 6],
            [1, 4, 7],
            [2, 5, 8],
            [0, 4, 8],
            [2, 4, 6],
        ];

        for (const line of lines) {
            const board: ("❌" | "⭕" | null)[] = Array(9).fill(null);
            for (const cell of line) {
                board[cell] = "⭕";
            }
            expect(getVelhaWinner(board)).toBe("⭕");
        }

        expect(getVelhaWinner(Array(9).fill(null))).toBeNull();
        expect(formatVelhaBoard(Array(9).fill(null))).toBe(
            "1️⃣2️⃣3️⃣\n4️⃣5️⃣6️⃣\n7️⃣8️⃣9️⃣",
        );
    });

    it("inatividade de 2 minutos encerra sem pontos e libera a trava", async () => {
        const sock = makeSock();
        await startAnaX(sock);

        // Jogada reinicia o timer.
        await vi.advanceTimersByTimeAsync(VELHA_INACTIVITY_MS - 1000);
        await move(sock, [ana], "5");
        await vi.advanceTimersByTimeAsync(VELHA_INACTIVITY_MS - 1000);
        expect(sentTexts(sock).join("\n")).not.toContain("Tempo esgotado");

        await vi.advanceTimersByTimeAsync(1000);
        expect(lastSent(sock).text).toContain("⏰ *Tempo esgotado!*");
        expect(lastSent(sock).text).toContain("ninguém ganhou pontos");
        expect(lastSent(sock).mentions).toEqual([bruno]);
        expect(addGamePoints).not.toHaveBeenCalled();

        await startVelhaGame(sock, userId, jid, commandMessage(ana, bruno));
        expect(lastSent(sock).text).toContain("JOGO DA VELHA");
    });

    it("jogar novamente: só um dos dois clica e respeita a trava", async () => {
        const sock = makeSock();
        await startAnaX(sock);

        await move(sock, [ana], "1");
        await move(sock, [bruno], "4");
        await move(sock, [ana], "2");
        await move(sock, [bruno], "5");
        await move(sock, [ana], "3");

        const buttonCall = sendButtonsMessage.mock.calls.at(-1) as unknown as [
            WASocket,
            string,
            { buttons: { id: string }[] },
        ];
        const buttonId = buttonCall[2].buttons[0].id;
        expect(buttonId.startsWith("velha:again:")).toBe(true);

        const before = sock.sendMessage.mock.calls.length;

        // Terceiro clicando: ignorado em silêncio.
        expect(
            await handleVelhaPlayAgain(
                sock,
                userId,
                commandMessage(carla),
                jid,
                [carla],
                buttonId,
            ),
        ).toBe(true);
        expect(sock.sendMessage.mock.calls.length).toBe(before);

        // Outro jogo começa no meio tempo: revanche é recusada pela trava.
        await startVelhaGame(sock, userId, jid, commandMessage(carla, ana));
        expect(
            await handleVelhaPlayAgain(
                sock,
                userId,
                commandMessage(brunoLid),
                jid,
                [brunoLid],
                buttonId,
            ),
        ).toBe(true);
        expect(lastSent(sock).text).toBe(
            "Já existe uma partida de jogo em andamento.",
        );

        // Depois do /stop, o mesmo botão ainda reinicia entre os dois,
        // com novo sorteio (agora o Bruno cai no ❌).
        stopActiveGame(userId, jid);
        vi.spyOn(Math, "random").mockReturnValue(0.99);
        expect(
            await handleVelhaPlayAgain(
                sock,
                userId,
                commandMessage(brunoLid),
                jid,
                [brunoLid],
                buttonId,
            ),
        ).toBe(true);
        expect(lastSent(sock).text).toContain(
            "❌ @5522222222222 ⭕ @5511111111111",
        );
    });
});
