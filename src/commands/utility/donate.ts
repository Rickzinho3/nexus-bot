import QRCode from "qrcode";
import { sendCopyButtons } from "baileys-buttons";
import type { Command } from "../types.js";
import { getCommandPrefix } from "../../database/settings.js";
import {
    buildPixPayload,
    DEFAULT_DONATION,
    MAX_DONATION,
    MIN_DONATION,
    parseAmount,
} from "../../utils/pix.js";

export const donateCommand: Command = {
    name: "donate",
    description: "Gera um QR Code Pix para doar ao Orbit",
    usage: "donate <valor>",
    category: "utility",
    async execute({ sock, jid, message, args, userId, reply }) {
        const amount = args[0] ? parseAmount(args[0]) : DEFAULT_DONATION;

        if (Number.isNaN(amount) || amount < MIN_DONATION || amount > MAX_DONATION) {
            const prefix = await getCommandPrefix(userId);
            await reply(
                `Use ${prefix}donate <valor> — valor entre R$ 1,00 e R$ 100.000,00.`,
            );
            return;
        }

        const payload = buildPixPayload(amount);
        const qrBuffer = await QRCode.toBuffer(payload, {
            width: 512,
            margin: 2,
            errorCorrectionLevel: "M",
        });

        const formattedAmount = amount.toLocaleString("pt-BR", {
            style: "currency",
            currency: "BRL",
        });

        await sock.sendMessage(jid, {
            image: qrBuffer,
            caption:
                `💜 *Doação de ${formattedAmount} para o Orbit*\n\n` +
                "Escaneie o QR Code ou copie a chave clicando no botão abaixo.\n\n" +
                "Ajude o Orbit a continuar crescendo!",
        }, {
            quoted: message
        });

        await sendCopyButtons(sock, jid, {
            text: "Código Pix copia e cola:",
            buttons: [{ displayText: "Copiar código Pix", copyCode: payload }],
        });
    },
};

export default donateCommand;
