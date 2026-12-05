// import { pool } from "./index.js";

// export interface BotPersonality {
//     personality: string;
// }

// export async function getBotPersonality(
//     userId: string
// ): Promise<string> {
//     if (!userId.trim()) {
//         throw new Error("[BOTPERSONALITY] userID inválido");
//     }

//     const result = await pool.query<{ personality: string }>(
//         `
//         SELECT bot_personality
//         FROM global_settings
//         WHERE user_id = $1
//         LIMIT 1`, 
//         [userId]
//     )

//     const botPersonality = result.rows[0];

//     if (!botPersonality) {
//         return 'Sem preferências salvas';
//     }

//     return botPersonality.personality;
// }