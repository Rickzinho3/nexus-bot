
import {
    connectWhatsApp,
    getWhatsAppQR,
    getWhatsAppSocket,
    stopWhatsApp,
} from "./whatsapp.js";

import {
    getWhatsAppSession,
} from "../database/whatsapp-sessions.js";

export async function startSession(
    userId: string,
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

    await connectWhatsApp(userId);
}

export async function getSessionStatus(
    userId: string,
) {
    if (!userId?.trim()) {
        throw new Error("[SESSION MANAGER] userId inválido.");
    }

    const session = await getWhatsAppSession(userId);

    return {
        status: session?.status ?? "disconnected",
        phoneNumber: session?.phone_number ?? null,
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

export async function stopSession(
    userId: string,
): Promise<void> {
    if (!userId?.trim()) {
        throw new Error("[SESSION MANAGER] userId inválido.");
    }

    await stopWhatsApp(userId);
}
