import { jidNormalizedUser, type WASocket, type WAMessage } from "@whiskeysockets/baileys";
import { getSenderJids } from "../handlers/permissions.js";

/** JIDs mencionados na mensagem, normalizados e sem repetição. */
export function getMentionedJids(message: WAMessage): string[] {
    const mentioned =
        message.message?.extendedTextMessage?.contextInfo?.mentionedJid ?? [];

    return [...new Set(mentioned.map((jid) => jidNormalizedUser(jid)))];
}

/**
 * Identidades de quem mandou o comando (número primeiro, LID depois),
 * para conferir com menções e registros que podem vir em outro formato.
 */
export function getSenderCandidates(
    message: WAMessage,
    sock: WASocket,
): string[] {
    return getSenderJids(message, sock);
}

/** Identidades do próprio bot (número e LID, quando conhecidos). */
export function getBotJids(sock: WASocket): string[] {
    const raw = [
        sock.user?.id,
        (sock.user as { lid?: string } | undefined)?.lid,
    ];

    return [
        ...new Set(
            raw
                .filter((jid): jid is string => !!jid)
                .map((jid) => jidNormalizedUser(jid)),
        ),
    ];
}

/** Identidades de um participante do grupo (número, id e LID). */
export interface ParticipantIdentities {
    id: string;
    lid?: string;
    phoneNumber?: string;
}

function isPhoneJid(jid: string): boolean {
    return jid.endsWith("@s.whatsapp.net");
}

/**
 * Forma canônica de um participante: o JID de número
 * (@s.whatsapp.net) sempre que ele é conhecido, venha a pessoa como
 * número ou como LID (@lid).
 *
 * Sem isso, o mesmo par gera chaves diferentes dependendo de quem manda:
 * quem manda chega com o número (participantAlt) e quem é mencionado pode
 * chegar como LID — e vice-versa quando o outro manda o comando.
 *
 * `aliases` são outras identidades já conhecidas da mesma pessoa (ex.: os
 * candidatos de quem mandou o comando). Se nenhum número for conhecido,
 * devolve o JID normalizado como veio.
 */
export function canonicalParticipantJid(
    jid: string,
    participants: ParticipantIdentities[],
    aliases: string[] = [],
): string {
    const known = new Set(
        [jid, ...aliases]
            .map((candidate) => jidNormalizedUser(candidate))
            .filter(Boolean),
    );

    for (const participant of participants) {
        const identities = [participant.phoneNumber, participant.id, participant.lid]
            .filter((identity): identity is string => !!identity)
            .map((identity) => jidNormalizedUser(identity));

        if (identities.some((identity) => known.has(identity))) {
            return identities.find(isPhoneJid) ?? identities[0];
        }
    }

    return [...known].find(isPhoneJid) ?? jidNormalizedUser(jid);
}
