import { randomUUID } from "node:crypto";
import { jidNormalizedUser, type WAMessage, type WASocket } from "@whiskeysockets/baileys";
import {
    quickReplyButton,
    sendButtonsMessage,
} from "../utils/buttons.ts/buttons.js";
import {
    desafioMessage,
    pickDesafio,
    pickVerdade,
    verdadeMessage,
} from "./verdade-desafio-content.js";

/**
 * /vod — verdade ou desafio com a garrafa girando.
 *
 * Brincadeira, não jogo: NÃO usa a trava de partidas (active-game), então
 * não bloqueia /quiz, /flag etc. nem é bloqueado por eles. Só existe uma
 * rodada de vod aguardando escolha por grupo, com expiração silenciosa
 * de 2 minutos.
 */

export const VOD_EXPIRY_MS = 2 * 60 * 1000;

export interface VodParticipant {
    /** JID usado para mencionar a pessoa. */
    mentionJid: string;
    /** Todas as identidades conhecidas (número e LID) para conferir o clique. */
    identityJids: string[];
}

interface VodRound {
    id: string;
    chosen: VodParticipant;
    expiresAt: number;
    timeout?: ReturnType<typeof setTimeout>;
}

const pendingRounds = new Map<string, VodRound>();

function getRoundKey(userId: string, groupJid: string): string {
    return `${userId}:${groupJid}`;
}

function mention(jid: string): string {
    return `@${jid.split("@")[0]}`;
}

export function vodStartMessage(chosenJid: string): string {
    return (
        "🍾 *Verdade ou desafio*\n\n" +
        `A garrafa girou e parou em ${mention(chosenJid)}!\n\n` +
        `${mention(chosenJid)}, escolha: verdade ou desafio?`
    );
}

/**
 * Inicia a rodada com a pessoa já sorteada pelo comando.
 * Retorna false (e avisa no grupo) se já houver uma aguardando escolha.
 */
export async function startVodRound(
    sock: WASocket,
    userId: string,
    groupJid: string,
    message: WAMessage,
    chosen: VodParticipant,
): Promise<boolean> {
    const key = getRoundKey(userId, groupJid);
    const existing = pendingRounds.get(key);

    if (existing && existing.expiresAt > Date.now()) {
        await sock.sendMessage(
            groupJid,
            {
                text: `🍾 Já tem uma rodada de verdade ou desafio aguardando a escolha de ${mention(existing.chosen.mentionJid)}.`,
                mentions: [existing.chosen.mentionJid],
            },
            { quoted: message },
        );
        return false;
    }

    if (existing?.timeout) {
        clearTimeout(existing.timeout);
    }

    const round: VodRound = {
        id: randomUUID(),
        chosen,
        expiresAt: Date.now() + VOD_EXPIRY_MS,
    };

    // Expiração silenciosa: sem mensagem de timeout.
    round.timeout = setTimeout(() => {
        if (pendingRounds.get(key) === round) {
            pendingRounds.delete(key);
        }
    }, VOD_EXPIRY_MS);

    pendingRounds.set(key, round);

    try {
        await sendButtonsMessage(sock, groupJid, {
            text: vodStartMessage(chosen.mentionJid),
            mentions: [chosen.mentionJid],
            buttons: [
                quickReplyButton(`vod:${round.id}:verdade`, "Verdade"),
                quickReplyButton(`vod:${round.id}:desafio`, "Desafio"),
            ],
            quoted: message,
        });
    } catch (error) {
        if (pendingRounds.get(key) === round) {
            pendingRounds.delete(key);
        }
        if (round.timeout) {
            clearTimeout(round.timeout);
        }
        throw error;
    }

    return true;
}

/**
 * Clique nos botões Verdade/Desafio. Só a pessoa escolhida pela garrafa
 * pode clicar; clique de outra pessoa é ignorado em silêncio, como nos
 * jogos. Retorna true se o botão era do vod (mesmo ignorado).
 */
export async function handleVodResponse(
    sock: WASocket,
    userId: string,
    message: WAMessage,
    groupJid: string,
    participantJids: string[],
    buttonId: string,
): Promise<boolean> {
    const [prefix, roundId, choice] = buttonId.split(":");

    if (
        prefix !== "vod" ||
        !roundId ||
        (choice !== "verdade" && choice !== "desafio")
    ) {
        return false;
    }

    const key = getRoundKey(userId, groupJid);
    const round = pendingRounds.get(key);

    if (!round || round.id !== roundId || round.expiresAt <= Date.now()) {
        if (round && round.expiresAt <= Date.now()) {
            pendingRounds.delete(key);
        }
        return true;
    }

    const isChosen = participantJids.some((jid) =>
        round.chosen.identityJids.includes(jidNormalizedUser(jid)),
    );
    if (!isChosen) {
        return true;
    }

    pendingRounds.delete(key);
    if (round.timeout) {
        clearTimeout(round.timeout);
    }

    const text =
        choice === "verdade"
            ? verdadeMessage(round.chosen.mentionJid, pickVerdade())
            : desafioMessage(round.chosen.mentionJid, pickDesafio());

    await sock.sendMessage(
        groupJid,
        { text, mentions: [round.chosen.mentionJid] },
        { quoted: message },
    );

    return true;
}

/** Só para os testes: limpa as rodadas pendentes em memória. */
export function clearPendingVodRounds(): void {
    for (const round of pendingRounds.values()) {
        if (round.timeout) {
            clearTimeout(round.timeout);
        }
    }
    pendingRounds.clear();
}
