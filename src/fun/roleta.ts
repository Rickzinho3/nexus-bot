import randomNumber from "../utils/randomNumber.js";

/**
 * Roleta-russa de mentira: 1 bala em 6 câmaras.
 * É só brincadeira — nunca expulsa, silencia ou adverte ninguém.
 *
 * O sorteio é injetável para os testes cobrirem as duas saídas.
 */
export function spinRoleta(
    sortear: (min: number, max: number) => number = randomNumber,
): boolean {
    // true = a bala estava na câmara sorteada.
    return sortear(1, 6) === 1;
}

export function roletaMessage(participantJid: string, bang: boolean): string {
    const mention = `@${participantJid.split("@")[0]}`;

    if (bang) {
        return (
            `🔫 *Roleta-russa*\n\n${mention} puxou o gatilho...\n\n` +
            "💥 *BANG!* A bala estava na câmara! 😵\n\n" +
            "É só brincadeira, ninguém foi removido do grupo."
        );
    }

    return (
        `🔫 *Roleta-russa*\n\n${mention} puxou o gatilho...\n\n` +
        "😮‍💨 *Clique!* A câmara estava vazia. Sobreviveu dessa vez!"
    );
}
