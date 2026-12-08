import { getAllUsers } from "../../database/users.js";
import type { Command } from "../types.js";

const users: Command = {
    name: "users",
    description: "Lista todos os usuários do banco",
    category: "admin",
    aliases: ["u"],
    permission: "admin",

    async execute({ reply }) {
        const users = await getAllUsers();

        if (users.length === 0) {
            await reply("Nenhum usuário encontrado.");
            return;
        }

        const userList = users
            .map((user) =>
                `👤 *${user.name}*\n📧 ${user.email}`,
            )
            .join("\n\n");

        await reply(`👥 *Usuários cadastrados* - *Total*: ${users.length}\n\n${userList}`)
    },
};

export default users;
