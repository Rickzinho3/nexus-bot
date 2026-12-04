// import type { Command } from "../types.js";
// import { GoogleGenAI } from "@google/genai";
// import fs from "node:fs/promises";
// import path from "node:path";

// const ai = new GoogleGenAI({
//     apiKey: process.env.GEMINI_API_KEY,
// });

// const imagem: Command = {
//     name: "imagem",
//     description: "Gera imagens usando inteligência artificial.",
//     category: "utility",
//     aliases: ["image", "img", "desenhar"],

//     async execute({ sock, jid, args, reply }) {
//         const prompt = args.join(" ");

//         if (!prompt) {
//             await reply(
//                 "🖼️ Descreva a imagem que deseja gerar.\n\nExemplo: .imagem um gato astronauta na lua"
//             );
//             return;
//         }

//         await reply("🎨 Estou criando sua imagem... Aguarde um momento.");

//         try {
//             const interaction = await ai.interactions.create({
//                 model: "gemini-nano-banana-2.1",
//                 input: prompt,
//             });

//             const generatedImage = interaction.output_image;

//             if (!generatedImage?.data) {
//                 await reply("❌ Não consegui gerar essa imagem.");
//                 return;
//             }

//             const buffer = Buffer.from(generatedImage.data, "base64");

//             await sock.sendMessage(jid, {
//                 image: buffer,
//                 caption: `🎨 *Imagem gerada pelo Nexus Bot*\n\n📝 ${prompt}`,
//             });

//         } catch (error) {
//             console.error("[IMAGE] Erro ao gerar imagem:", error);
//             await reply("❌ Ocorreu um erro ao gerar a imagem.");
//         }
//     },
// };

// export default imagem;