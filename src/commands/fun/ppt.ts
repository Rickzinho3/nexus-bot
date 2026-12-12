import randomNumber from "../../utils/randomNumber.js";
import { Command } from "../types.js";

const opcoes: string[] = ['pedra', 'papel', 'tesoura'];
const icons = ['🪨', '📃', '✂️'];

const ppt: Command= {
    name: 'ppt',
    description: 'Joga pedra, papel e tesoura com o bot',
    category: 'brincadeiras',
    usage: 'ppt <pedra | papel | tesoura>',

    async execute({ args, reply }) {
        const userChoice = args[0];
        const userChoiceToIndex = userChoice === 'pedra' ? 0 : userChoice === 'papel' ? 1 : 2

        const index = randomNumber(0, 2);
        const botChoice = opcoes[index];
        let userWin: boolean = false;

        if(!opcoes.includes(userChoice)) {
            await reply("Escolha uma opção entre pedra, papel ou tesoura.")
            return;
        }

        if(userChoice === botChoice) {
            await reply(
                `Você jogou *${userChoice}* ${icons[userChoiceToIndex]}.\n\nO bot jogou *${botChoice}* ${icons[index]}.\n\nDeu empate!`
            );
            return;
        }

        if(userChoice === 'tesoura' && botChoice === 'papel') userWin = true;
        if(userChoice === 'pedra' && botChoice === 'tesoura') userWin = true;
        if(userChoice === 'papel' && botChoice === 'pedra') userWin = true;

        if(userChoice === 'pedra' && botChoice === 'papel') userWin = false;
        if(userChoice === 'papel' && botChoice === 'tesoura') userWin = false;
        if(userChoice === 'tesoura' && botChoice === 'pedra') userWin = false;


        await reply(
            `Você jogou *${userChoice}* ${icons[userChoiceToIndex]}.\n\nO bot jogou *${botChoice}* ${icons[index]}.\n\n` +
            `${userWin ? 'Jogador ganhou!' : 'O bot ganhou!'}`
        )
    }
}

export default ppt;