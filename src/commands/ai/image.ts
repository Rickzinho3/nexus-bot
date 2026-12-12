import type { Command } from "../types.js";
import { getCommandPrefix } from "../../database/settings.js";

/**
 * Geração de imagens via Pollinations (gen.pollinations.ai), com chave.
 *
 * O Gemini não tem nível gratuito pra imagem na API, por isso o código
 * antigo ficou comentado. Aqui a chave fica em POLLINATIONS_API_KEY
 * (criar em enter.pollinations.ai, login com GitHub; os créditos
 * gratuitos vêm das quests da plataforma).
 *
 * Modelo: FLUX.1 Schnell, o mais barato do catálogo (0,002 pollen por
 * imagem, ~US$ 0,002) e sem logo. Pra trocar, é só mudar a constante:
 * o padrão da API é "tongyi-mai/z-image-turbo" (0,004 pollen/imagem).
 */
const MODEL = "black-forest-labs/flux.1-schnell";

const imagem: Command = {
    name: "imagem",
    description: "Gera imagens usando inteligência artificial.",
    usage: "imagem <descrição>",
    category: "ai",
    aliases: ["image", "img", "desenhar"],

    async execute({ sock, jid, userId, args, reply }) {
        const prompt = args.join(" ").trim();

        if (!prompt) {
            const prefix = await getCommandPrefix(userId);
            await reply(
                `🖼️ Descreva a imagem que deseja gerar.\n\nExemplo: ${prefix}imagem um gato astronauta na lua`,
            );
            return;
        }

        const apiKey = process.env.POLLINATIONS_API_KEY;
        if (!apiKey) {
            console.error(
                "[IMAGE] POLLINATIONS_API_KEY não configurada no ambiente.",
            );
            await reply(
                "❌ A geração de imagens não está configurada no momento.",
            );
            return;
        }

        await reply("🎨 Estou criando sua imagem... Aguarde um momento.");

        try {
            const params = new URLSearchParams({
                model: MODEL,
                width: "1024",
                height: "1024",
                // Seed aleatória: o mesmo prompt gera uma imagem nova.
                seed: String(Math.floor(Math.random() * 1_000_000)),
                safe: "true",
            });
            const url =
                `https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}` +
                `?${params.toString()}`;

            const response = await fetch(url, {
                headers: { Authorization: `Bearer ${apiKey}` },
                signal: AbortSignal.timeout(90_000),
            });

            if (!response.ok) {
                const errorBody = await response.text().catch(() => "");
                console.error(
                    `[IMAGE] Pollinations respondeu ${response.status}:`,
                    errorBody,
                );

                // A API devolve um código legível (ex.: KEY_BUDGET_EXHAUSTED,
                // INSUFFICIENT_BALANCE, QUEST_POLLEN_RESTRICTED). Mostrar o
                // código na resposta ajuda a diagnosticar sem abrir os logs.
                let errorCode = "";
                try {
                    const parsed = JSON.parse(errorBody) as {
                        error?: { code?: string };
                    };
                    errorCode = parsed.error?.code ?? "";
                } catch {
                    // Corpo não-JSON: segue sem código.
                }
                const codeSuffix = errorCode ? ` (${errorCode})` : "";

                if (response.status === 401 || response.status === 403) {
                    await reply(
                        `❌ A chave de geração de imagens está inválida. Avise o administrador do bot.${codeSuffix}`,
                    );
                } else if (response.status === 402) {
                    await reply(
                        `❌ Os créditos de geração de imagens acabaram. Tente de novo mais tarde.${codeSuffix}`,
                    );
                } else if (response.status === 429) {
                    await reply(
                        "⏳ Muitas imagens sendo geradas agora. Tente de novo em instantes.",
                    );
                } else {
                    await reply("❌ Não consegui gerar essa imagem.");
                }
                return;
            }

            const contentType = response.headers.get("content-type") ?? "";
            if (!contentType.startsWith("image/")) {
                console.error(
                    `[IMAGE] Resposta inesperada do Pollinations: ${contentType}`,
                );
                await reply("❌ Não consegui gerar essa imagem.");
                return;
            }

            const buffer = Buffer.from(await response.arrayBuffer());

            await sock.sendMessage(jid, {
                image: buffer,
                caption: `🎨 *Imagem gerada pelo Nexus Bot*\n\n📝 ${prompt}`,
            });
        } catch (error) {
            console.error("[IMAGE] Erro ao gerar imagem:", error);

            if (
                error instanceof Error &&
                (error.name === "TimeoutError" || error.name === "AbortError")
            ) {
                await reply(
                    "⏳ A geração demorou demais e foi cancelada. Tente de novo.",
                );
                return;
            }

            await reply("❌ Ocorreu um erro ao gerar a imagem.");
        }
    },
};

export default imagem;
