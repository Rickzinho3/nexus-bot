
import {
    BufferJSON,
    initAuthCreds,
    proto,
} from "@whiskeysockets/baileys";

import type {
    AuthenticationCreds,
    AuthenticationState,
    SignalDataSet,
    SignalDataTypeMap,
} from "@whiskeysockets/baileys";

import {
    getWhatsAppAuthState,
    saveWhatsAppAuthState,
} from "../database/whatsapp-sessions.js";

interface SerializedAuthState {
    creds: AuthenticationCreds;
    keys: Partial<
        Record<
            keyof SignalDataTypeMap,
            Record<string, unknown>
        >
    >;
}

export async function useNeonAuthState(
    userId: string
): Promise<{
    state: AuthenticationState;
    saveCreds: () => Promise<void>;
}> {
    if (!userId || !userId.trim()) {
        throw new Error("[AUTH] userId inválido.");
    }

    console.log("[AUTH] Recuperando autenticação do Neon...");

    const storedData = await getWhatsAppAuthState(userId);

    let creds: AuthenticationCreds;
    const keysData: SerializedAuthState["keys"] = {};

    if (storedData) {
        const parsed = JSON.parse(
            storedData,
            BufferJSON.reviver
        ) as SerializedAuthState;

        if (!parsed.creds || !parsed.keys) {
            throw new Error(
                "[AUTH] Estado de autenticação armazenado inválido."
            );
        }

        creds = parsed.creds;

        for (const [type, values] of Object.entries(parsed.keys)) {
            if (values) {
                keysData[
                    type as keyof SignalDataTypeMap
                ] = values;
            }
        }

        console.log("[AUTH] Autenticação recuperada do Neon.");
    } else {
        creds = initAuthCreds();

        console.log("[AUTH] Nova autenticação inicializada.");
    }

    // Fila para impedir gravações simultâneas de estados diferentes.
    let writeQueue: Promise<void> = Promise.resolve();

    const persistAuthState = (): Promise<void> => {
        const nextWrite = writeQueue
            .catch(() => undefined)
            .then(async () => {
                const serialized = JSON.stringify(
                    {
                        creds,
                        keys: keysData,
                    },
                    BufferJSON.replacer
                );

                await saveWhatsAppAuthState(
                    userId,
                    serialized
                );
            });

        writeQueue = nextWrite;

        return nextWrite;
    };

    const keys: AuthenticationState["keys"] = {
        get: async (type, ids) => {
            const category: Record<string, unknown> = keysData[type] ?? {};
            const result: Record<string, unknown> = {};

            for (const id of ids) {
                let value = category[id];

                if (value !== undefined && value !== null) {
                    if (type === "app-state-sync-key") {
                        value =
                            proto.Message.AppStateSyncKeyData.fromObject(
                                value as object
                            );
                    }

                    result[id] = value;
                }
            }

            return result as {
                [id: string]: SignalDataTypeMap[typeof type];
            };
        },

        set: async (data: SignalDataSet) => {
            for (const [type, entries] of Object.entries(data)) {
                if (!entries) continue;

                const category =
                    keysData[type as keyof SignalDataTypeMap] ?? {};

                for (const [id, value] of Object.entries(entries)) {
                    if (value === null || value === undefined) {
                        delete category[id];
                    } else {
                        category[id] = value;
                    }
                }

                keysData[type as keyof SignalDataTypeMap] = category;
            }

            await persistAuthState();
        },
    };

    const state: AuthenticationState = {
        creds,
        keys,
    };

    return {
        state,

        saveCreds: async () => {
            await persistAuthState();
        },
    };
}
