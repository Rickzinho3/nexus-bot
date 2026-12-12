import randomNumber from "../../utils/randomNumber.js";
import { Command } from "../types.js";

const opcoes: string[] = ['pedra', 'papel', 'tesoura'] as const;
const icons = ['🪨', '📃', '✂️'];

const vence: Record<string, string> = {
    pedra: 'papel',
    papel: 'tesoura',
    tesoura: 'papel'
}

const ppt: Command= {
    name: 'ppt',
    description: 'Joga pedra, papel e tesoura com o bot',
    category: 'brincadeiras',
    usage: 'ppt <pedra | papel | tesoura>',

    async execute({ args, reply }) {
        const userChoice = args[0]?.toLowerCase();

        if(!userChoice || !userChoice.includes(userChoice as typeof opcoes[number])) {
            await reply("Escolha uma opção entre pedra, papel ou tesoura.")
            return;
        }

        const userIndex = opcoes.indexOf(userChoice as typeof opcoes[number])

        const botIndex = randomNumber(0, 2);
        const botChoice = opcoes[botIndex];

        const userWin: boolean = vence[userChoice] === botChoice;
        const draw = userChoice === botChoice;

        const result = draw
        ? 'Deu empate!'
        : userWin
        ? 'Jogador ganhou!'
        : 'o Bot ganhou!'

        await reply(
            `Você jogou *${userChoice}* ${icons[userIndex]}.\n\n` +
            `O bot jogou *${botChoice}* ${icons[botIndex]}.\n\n` +
            result
        )
    }
}

export default ppt;