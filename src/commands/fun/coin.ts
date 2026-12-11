import { Command } from "../types.js";
import randomNumber from "../../utils/randomNumber.js";

const values: string[] = ['Cara', 'Coroa'];

const coin: Command = {
    name: "moeda",
    description: "Joga uma moeda",
    category: "brincadeiras",
    usage: "moeda",
    aliases: ["coin"],
    
    async execute({ reply }){
        const chosenFace: string = values[randomNumber(0, 1)];

        await reply(
            `🪙 a moeda foi jogada!\n\n${chosenFace === 'Cara' ? 'Deu cara 🤠.' : 'Deu coroa 👵.'}`,
        )
    }
}

export default coin;