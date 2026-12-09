
import {
    connectWhatsApp,
    getWhatsAppPhoneNumber,
    getWhatsAppQR,
    getWhatsAppSocket,
    getWhatsAppQRValue,
    getWhatsAppPairingCode,
    getWhatsAppProfileName,
    getWhatsAppProfilePicture,
    getWhatsAppConnectionMethod,
    stopWhatsApp,
    type ConnectOptions,
    toInternationalPhone,
} from "./whatsapp.js";

import {
    getWhatsAppSession,
    getWhatsAppSessionsToRestore,
    updateWhatsAppPhoneNumber,
} from "../database/whatsapp-sessions.js";

export async function startSession(
    userId: string,
    options: ConnectOptions = {},
): Promise<void> {
    if (!userId?.trim()) {
        throw new Error("[SESSION MANAGER] userId inválido.");
    }

    const existingSession = await getWhatsAppSession(userId);

    if (existingSession?.status === "connected") {
        const socket = getWhatsAppSocket(userId);

        if (socket?.ws.isOpen) {
            return;
        }
    }

    await connectWhatsApp(userId, options);
}

export async function getSessionStatus(
    userId: string,
) {
    if (!userId?.trim()) {
        throw new Error("[SESSION MANAGER] userId inválido.");
    }

    const session = await getWhatsAppSession(userId);
    const livePhone = getWhatsAppPhoneNumber(userId);
    const storedPhone = toInternationalPhone(session?.phone_number);
    const phoneNumber = toInternationalPhone(livePhone) ?? storedPhone;

    if (livePhone && phoneNumber !== storedPhone) {
        await updateWhatsAppPhoneNumber(userId, phoneNumber);
    }

    const method = getWhatsAppConnectionMethod(userId);
    const pairing = getWhatsAppPairingCode(userId);
    const stored = session?.status ?? "disconnected";

    // No banco o estado de espera é sempre "waiting_qr"; para a API, o modo
    // código aparece como "waiting_code" e informa até quando o código vale.
    const waitingForCode = stored === "waiting_qr" && method === "code";

    return {
        status: waitingForCode ? "waiting_code" : stored,
        method,
        phoneNumber,
        profileName: getWhatsAppProfileName(userId),
        ...(waitingForCode && pairing ? { pairingExpiresAt: pairing.expiresAt } : {}),
    };
}

export function getSessionQR(
    userId: string,
): string | null {
    if (!userId?.trim()) {
        throw new Error("[SESSION MANAGER] userId inválido.");
    }

    return getWhatsAppQR(userId);
}

export function getSessionQRValue(
    userId: string,
): string | null {
    if (!userId?.trim()) {
        throw new Error("[SESSION MANAGER] userId inválido.");
    }

    return getWhatsAppQRValue(userId);
}

export function getSessionPairingCode(
    userId: string,
): { code: string; expiresAt: string } | null {
    if (!userId?.trim()) {
        throw new Error("[SESSION MANAGER] userId inválido.");
    }

    return getWhatsAppPairingCode(userId);
}

export async function getSessionProfilePicture(
    userId: string,
) {
    if (!userId?.trim()) {
        throw new Error("[SESSION MANAGER] userId inválido.");
    }

    return getWhatsAppProfilePicture(userId);
}

export async function stopSession(
    userId: string,
): Promise<void> {
    if (!userId?.trim()) {
        throw new Error("[SESSION MANAGER] userId inválido.");
    }

    await stopWhatsApp(userId);
}

/**
 * Restaura automaticamente as sessões existentes
 * após a inicialização do serviço.
 */
export async function restoreExistingSessions(): Promise<void> {
    console.log("[SESSION MANAGER] Iniciando recuperação de sessões...");

    const userIds = await getWhatsAppSessionsToRestore();

    if (userIds.length === 0) {
        console.log("[SESSION MANAGER] Nenhuma sessão para recuperar.");
        return;
    }

    console.log(
        `[SESSION MANAGER] ${userIds.length} sessão(ões) encontrada(s).`
    );

    for (const userId of userIds) {
        let restored = false;

        for (let attempt = 1; attempt <= 3; attempt += 1) {
            try {
                console.log(
                    `[SESSION MANAGER] Restaurando sessão do usuário ${userId} (tentativa ${attempt}/3)...`,
                );

                await startSession(userId);
                restored = true;
                break;
            } catch (error) {
                console.error(
                    `[SESSION MANAGER] Falha ao restaurar sessão de ${userId} (tentativa ${attempt}/3):`,
                    error,
                );

                if (attempt < 3) {
                    await new Promise((resolve) =>
                        setTimeout(resolve, attempt * 2_000),
                    );
                }
            }
        }

        if (restored) {
            console.log(
                `[SESSION MANAGER] Recuperação iniciada para ${userId}.`,
            );
        } else {
            console.error(
                `[SESSION MANAGER] Recuperação abandonada após 3 tentativas para ${userId}.`,
            );
        }
    }

    console.log("[SESSION MANAGER] Processo de recuperação concluído.");
}
