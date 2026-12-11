import type { Marriage } from "../database/marriages.js";

/**
 * Brincadeira de casamento: /casar, /aceito, /recuso, /divorciar, /casais.
 *
 * O casamento em si é persistido no banco (src/database/marriages.ts) e
 * sobrevive a restart. A proposta pendente fica só em memória, com
 * expiração de 5 minutos: se o bot reiniciar, basta pedir de novo.
 *
 * As funções recebem as operações de banco como dependência para os
 * testes rodarem sem banco de verdade.
 */

export const PROPOSAL_TTL_MS = 5 * 60 * 1000;

export interface MarriageStore {
    getMarriageFor(
        userId: string,
        groupJid: string,
        participantJid: string,
    ): Promise<Marriage | null>;
    listMarriages(userId: string, groupJid: string): Promise<Marriage[]>;
    createMarriage(
        userId: string,
        groupJid: string,
        firstJid: string,
        secondJid: string,
    ): Promise<boolean>;
    deleteMarriageFor(
        userId: string,
        groupJid: string,
        participantJid: string,
    ): Promise<string | null>;
}

interface PendingProposal {
    proposerJid: string;
    targetJid: string;
    expiresAt: number;
}

// Chave: `${userId}:${groupJid}:${targetJid}` — uma proposta pendente
// por pessoa pedida em cada grupo.
const pendingProposals = new Map<string, PendingProposal>();

function proposalKey(userId: string, groupJid: string, targetJid: string) {
    return `${userId}:${groupJid}:${targetJid}`;
}

function mention(jid: string): string {
    return `@${jid.split("@")[0]}`;
}

function partnerOf(marriage: Marriage, participantJid: string): string {
    return marriage.participantAJid === participantJid
        ? marriage.participantBJid
        : marriage.participantAJid;
}

/** Remove propostas vencidas (chamado nas leituras, sem timer global). */
export function pruneExpiredProposals(now: number = Date.now()): void {
    for (const [key, proposal] of pendingProposals) {
        if (proposal.expiresAt <= now) {
            pendingProposals.delete(key);
        }
    }
}

export interface FunReply {
    text: string;
    mentions: string[];
}

export async function proposeMarriage(
    store: MarriageStore,
    userId: string,
    groupJid: string,
    proposerJid: string,
    targetJid: string,
    prefix: string,
    now: number = Date.now(),
): Promise<FunReply> {
    pruneExpiredProposals(now);

    const proposerMarriage = await store.getMarriageFor(
        userId,
        groupJid,
        proposerJid,
    );
    if (proposerMarriage) {
        const partner = partnerOf(proposerMarriage, proposerJid);
        return {
            text: `💍 ${mention(proposerJid)}, você já está casado(a) com ${mention(partner)} neste grupo.`,
            mentions: [proposerJid, partner],
        };
    }

    const targetMarriage = await store.getMarriageFor(
        userId,
        groupJid,
        targetJid,
    );
    if (targetMarriage) {
        const partner = partnerOf(targetMarriage, targetJid);
        return {
            text: `💍 ${mention(targetJid)} já está casado(a) com ${mention(partner)} neste grupo.`,
            mentions: [targetJid, partner],
        };
    }

    const key = proposalKey(userId, groupJid, targetJid);
    const existing = pendingProposals.get(key);
    if (existing) {
        return {
            text:
                existing.proposerJid === proposerJid
                    ? `💍 Você já pediu ${mention(targetJid)} em casamento. Aguarde a resposta!`
                    : `💍 Já existe um pedido de casamento pendente para ${mention(targetJid)}.`,
            mentions: [targetJid],
        };
    }

    // Quem já fez um pedido aguardando resposta não faz outro ao mesmo tempo.
    for (const [otherKey, proposal] of pendingProposals) {
        if (
            otherKey.startsWith(`${userId}:${groupJid}:`) &&
            proposal.proposerJid === proposerJid
        ) {
            return {
                text: `💍 Você já fez um pedido de casamento e está aguardando a resposta de ${mention(proposal.targetJid)}.`,
                mentions: [proposal.targetJid],
            };
        }
    }

    pendingProposals.set(key, {
        proposerJid,
        targetJid,
        expiresAt: now + PROPOSAL_TTL_MS,
    });

    return {
        text:
            `💍 *Pedido de casamento*\n\n` +
            `${mention(proposerJid)} pediu ${mention(targetJid)} em casamento! 💕\n\n` +
            `${mention(targetJid)}, responda *${prefix}aceito* para aceitar ` +
            `ou *${prefix}recuso* para recusar.\n` +
            "O pedido expira em 5 minutos.",
        mentions: [proposerJid, targetJid],
    };
}

/**
 * Resolve a proposta pendente para quem mandou /aceito ou /recuso.
 * `senderJids` traz os candidatos de identidade (número e LID): a proposta
 * casa com qualquer um deles, mas o casamento é gravado com o primeiro.
 */
export async function answerProposal(
    store: MarriageStore,
    userId: string,
    groupJid: string,
    senderJids: string[],
    accept: boolean,
    now: number = Date.now(),
): Promise<FunReply> {
    pruneExpiredProposals(now);

    let foundKey: string | null = null;
    let proposal: PendingProposal | null = null;

    for (const candidate of senderJids) {
        const key = proposalKey(userId, groupJid, candidate);
        const pending = pendingProposals.get(key);
        if (pending) {
            foundKey = key;
            proposal = pending;
            break;
        }
    }

    if (!foundKey || !proposal) {
        return {
            text: "💍 Você não tem nenhum pedido de casamento pendente.",
            mentions: [],
        };
    }

    pendingProposals.delete(foundKey);
    const targetJid = senderJids[0] ?? proposal.targetJid;

    if (!accept) {
        return {
            text: `💔 ${mention(targetJid)} recusou o pedido de casamento de ${mention(proposal.proposerJid)}. Fica para a próxima!`,
            mentions: [targetJid, proposal.proposerJid],
        };
    }

    const created = await store.createMarriage(
        userId,
        groupJid,
        proposal.proposerJid,
        targetJid,
    );

    if (!created) {
        return {
            text: "💍 Não deu para realizar o casamento: um dos dois já está casado neste grupo.",
            mentions: [proposal.proposerJid, targetJid],
        };
    }

    return {
        text:
            "💒 *Casamento realizado!*\n\n" +
            `${mention(proposal.proposerJid)} e ${mention(targetJid)} agora estão casados! 💍💕\n\n` +
            "Que sejam felizes (pelo menos até alguém pedir o divórcio 😅).",
        mentions: [proposal.proposerJid, targetJid],
    };
}

export async function divorce(
    store: MarriageStore,
    userId: string,
    groupJid: string,
    senderJids: string[],
): Promise<FunReply> {
    for (const candidate of senderJids) {
        const exPartner = await store.deleteMarriageFor(
            userId,
            groupJid,
            candidate,
        );
        if (exPartner) {
            return {
                text: `💔 ${mention(candidate)} e ${mention(exPartner)} se divorciaram. O casamento acabou.`,
                mentions: [candidate, exPartner],
            };
        }
    }

    return {
        text: "💍 Você não está casado(a) neste grupo.",
        mentions: [],
    };
}

export async function listCouples(
    store: MarriageStore,
    userId: string,
    groupJid: string,
    prefix: string,
): Promise<FunReply> {
    const marriages = await store.listMarriages(userId, groupJid);

    if (marriages.length === 0) {
        return {
            text:
                "💍 Ainda não há casais casados neste grupo.\n\n" +
                `Que tal começar com ${prefix}casar @membro?`,
            mentions: [],
        };
    }

    const lines = marriages.map(
        (marriage, index) =>
            `${index + 1}. ${mention(marriage.participantAJid)} 💕 ${mention(marriage.participantBJid)}`,
    );
    const mentions = marriages.flatMap((marriage) => [
        marriage.participantAJid,
        marriage.participantBJid,
    ]);

    return {
        text: `💒 *Casais do grupo*\n\n${lines.join("\n")}`,
        mentions,
    };
}

/** Só para os testes: limpa as propostas pendentes em memória. */
export function clearPendingProposals(): void {
    pendingProposals.clear();
}
