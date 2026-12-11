import { text } from "node:stream/consumers";
import { Command } from "../types.js";
import randomNumber from "../../utils/randomNumber.js";

const values: number[] = [1, 2, 3, 4, 5, 6];

const die: Command = {
    name: "dado",
    description: "Rola um dado de 6 lados",
    category: "brincadeiras",
    usage: "dado",
    
    async execute({ sock, jid, userId, message, reply }){
        const chosenNumber: number = values[randomNumber(0, 5)];

        await reply(
            `🎲 o dado foi jogado!\n\nO número que caiu foi o ${chosenNumber}.`,
        )
    }
}

export default die;