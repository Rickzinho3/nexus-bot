import { getJokeById, getJokesListLength } from "../../utils/piadas.js";
import randomNumber from "../../utils/randomNumber.js";
import { Command } from "../types.js";

const piada: Command = {
    name: 'piada',
    description: 'Conta uma piada ruim ou pesada',
    category: 'brincadeiras',
    usage: 'piada',
    aliases: ['joke'],

    async execute({ reply }){
        await reply(
            getJokeById(randomNumber(0, getJokesListLength())),
        );
    }
}

export default piada;