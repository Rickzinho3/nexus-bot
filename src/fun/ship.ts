/**
 * Compatibilidade do /ship.
 *
 * A porcentagem é determinística para o mesmo par (hash dos dois JIDs,
 * ordem não importa): não dá para repetir o comando até sair 100%.
 * Os JIDs precisam vir canonicalizados (número, não LID) — ver
 * canonicalParticipantJid em participants.ts; senão o mesmo par dá
 * porcentagens diferentes dependendo de quem manda o comando.
 */
export function shipPercentage(firstJid: string, secondJid: string): number {
    const pair = [firstJid, secondJid].sort().join("|");

    // FNV-1a de 32 bits.
    let hash = 0x811c9dc5;
    for (let i = 0; i < pair.length; i++) {
        hash ^= pair.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }

    return (hash >>> 0) % 101;
}

export function shipPhrase(percentage: number): string {
    if (percentage >= 90) return "Tem química aí! 🔥";
    if (percentage >= 75) return "Esse casal tem futuro! 💕";
    if (percentage >= 50) return "Pode dar certo, é só caprichar! 😉";
    if (percentage >= 25) {
        return "A amizade é forte, o romance nem tanto... 😅";
    }
    return "Melhor ficarem só na amizade mesmo! 🧊";
}

export function shipMessage(
    firstJid: string,
    secondJid: string,
): { text: string; percentage: number } {
    const percentage = shipPercentage(firstJid, secondJid);
    const first = `@${firstJid.split("@")[0]}`;
    const second = `@${secondJid.split("@")[0]}`;

    return {
        percentage,
        text:
            `💘 *Ship*\n\n${first} + ${second}\n\n` +
            `Compatibilidade: *${percentage}%*\n${shipPhrase(percentage)}`,
    };
}
