import randomNumber from "../utils/randomNumber.js";

/**
 * Roleta-russa de mentira: 1 bala em 6 câmaras.
 * É só brincadeira — nunca expulsa, silencia ou adverte ninguém.
 *
 * Quem joga escolhe um número de câmara de 1 a 6; o bot sorteia em qual
 * câmara está a bala. O sorteio é injetável para os testes cobrirem as
 * duas saídas.
 */
export function parseRoletaChoice(args: string[]): number | null {
    if (args.length !== 1 || !/^\d+$/.test(args[0])) {
        return null;
    }

    const choice = Number(args[0]);
    return choice >= 1 && choice <= 6 ? choice : null;
}

export function spinRoleta(
    choice: number,
    sortear: (min: number, max: number) => number = randomNumber,
): boolean {
    // true = a bala estava na câmara escolhida.
    return sortear(1, 6) === choice;
}

export function roletaUsageMessage(prefix: string): string {
    return (
        "🔫 Escolha um número de câmara de 1 a 6.\n\n" +
        `Exemplo: ${prefix}roleta 3`
    );
}

export function roletaMessage(
    participantJid: string,
    bang: boolean,
    choice: number,
): string {
    const mention = `@${participantJid.split("@")[0]}`;

    if (bang) {
        return (
            `🔫 *Roleta-russa*\n\n${mention} escolheu a câmara ${choice} e puxou o gatilho...\n\n` +
            `💥 *BANG!* A bala estava na câmara ${choice}! 😵\n\n` +
            "É só brincadeira, ninguém foi removido do grupo."
        );
    }

    return (
        `🔫 *Roleta-russa*\n\n${mention} escolheu a câmara ${choice} e puxou o gatilho...\n\n` +
        `😮‍💨 *Clique!* A câmara ${choice} estava vazia. Sobreviveu dessa vez!`
    );
}
