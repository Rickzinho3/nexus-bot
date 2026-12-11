/**
 * Trava compartilhada de partidas de jogos.
 *
 * Só pode existir uma partida de jogo por grupo (chave `userId:jid`),
 * não importa qual seja o jogo: /flag, /quiz e os próximos (/matematica
 * etc.) disputam a mesma trava.
 *
 * Como um jogo novo deve usar:
 * 1. Antes de iniciar, chame `tryStartActiveGame(userId, jid, "nome", parar)`.
 *    Se retornar `null`, já há uma partida em andamento: responda
 *    `GAME_IN_PROGRESS_MESSAGE` e não inicie nada (nem timers, nem botões).
 * 2. A função `parar` deve encerrar a partida sem dar pontos: marcar como
 *    inativa, limpar os timers de dica/timeout e remover a partida do mapa
 *    do próprio jogo. É ela que o comando /stop chama.
 * 3. Em todos os fins da partida (acerto, timeout, erro), chame
 *    `handle.release()` para liberar a trava. Sem isso, nenhum outro jogo
 *    consegue iniciar naquele grupo.
 */

export const GAME_IN_PROGRESS_MESSAGE =
    "Já existe uma partida de jogo em andamento.";

interface ActiveGameEntry {
    game: string;
    stop: () => void;
}

export interface ActiveGameHandle {
    release(): void;
}

const activeGames = new Map<string, ActiveGameEntry>();

function getGameKey(userId: string, jid: string): string {
    return `${userId}:${jid}`;
}

export function hasActiveGame(userId: string, jid: string): boolean {
    return activeGames.has(getGameKey(userId, jid));
}

/**
 * Tenta registrar a partida como a ativa do grupo. Retorna o handle para
 * liberar a trava no fim, ou `null` se já houver uma partida em andamento.
 */
export function tryStartActiveGame(
    userId: string,
    jid: string,
    game: string,
    stop: () => void,
): ActiveGameHandle | null {
    const gameKey = getGameKey(userId, jid);

    if (activeGames.has(gameKey)) {
        return null;
    }

    const entry: ActiveGameEntry = { game, stop };
    activeGames.set(gameKey, entry);

    return {
        release() {
            // Só libera se a trava ainda for desta partida, para não
            // liberar a trava de um jogo que começou depois.
            if (activeGames.get(gameKey) === entry) {
                activeGames.delete(gameKey);
            }
        },
    };
}

/**
 * Para a partida de jogo atual do grupo, sem dar pontos a ninguém.
 * Retorna `true` se havia uma partida e ela foi encerrada.
 */
export function stopActiveGame(userId: string, jid: string): boolean {
    const gameKey = getGameKey(userId, jid);
    const entry = activeGames.get(gameKey);

    if (!entry) {
        return false;
    }

    // Remove antes de parar: o release() da partida vira no-op e nenhum
    // timer que dispare durante a parada encontra a trava ocupada por ela.
    activeGames.delete(gameKey);
    entry.stop();

    return true;
}
