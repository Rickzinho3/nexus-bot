import randomNumber from "../../utils/randomNumber.js";
import { Command } from "../types.js";

const opcoes: string[] = ['pedra', 'papel', 'tesoura'];

const ppt: Command= {
    name: 'ppt',
    description: 'Joga pedra, papel e tesoura com o bot',
    category: 'brincadeiras',
    usage: 'ppt <pedra | papel | tesoura>',

    async execute({ args, reply }) {
        const user_choice = args[0];
        const bot_choice = opcoes[randomNumber(0, 2)];
        let user_win: boolean = false;

        if(!opcoes.includes(user_choice)) {
            await reply("Escolha uma opção entre pedra, papel ou tesoura.")
            return;
        }

        if(user_choice === bot_choice) {
            await reply(
                `Você jogou *${user_choice}*.\n\nO bot jogou *${bot_choice}*.\n\nDeu empate!`
            );
            return;
        }

        if(user_choice === 'tesoura' && bot_choice === 'papel') user_win = true;
        if(user_choice === 'pedra' && bot_choice === 'tesoura') user_win = true;
        if(user_choice === 'papel' && bot_choice === 'pedra') user_win = true;

        if(user_choice === 'pedra' && bot_choice === 'papel') user_win = false;
        if(user_choice === 'papel' && bot_choice === 'tesoura') user_win = false;
        if(user_choice === 'tesoura' && bot_choice === 'pedra') user_win = false;


        await reply(
            `Você jogou *${user_choice}*.\n\nO bot jogou *${bot_choice}*.\n\n` +
            `${user_win ? 'Jogador ganhou!' : 'O bot ganhou!'}`
        )
    }
}

export default ppt;