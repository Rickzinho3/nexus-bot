
import {
    createCipheriv,
    createDecipheriv,
    randomBytes,
} from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

interface EncryptedPayload {
    version: 1;
    iv: string;
    authTag: string;
    encryptedData: string;
}

function getEncryptionKey(): Buffer {
    const secret = process.env.SECRET_KEY;

    if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) {
        throw new Error(
            "[SECURITY] SECRET_KEY deve conter exatamente 64 caracteres hexadecimais."
        );
    }

    return Buffer.from(secret, "hex");
}

export function encryptData(data: string): string {
    const key = getEncryptionKey();
    const iv = randomBytes(IV_LENGTH);

    const cipher = createCipheriv(ALGORITHM, key, iv);

    const encrypted = Buffer.concat([
        cipher.update(data, "utf8"),
        cipher.final(),
    ]);

    const payload: EncryptedPayload = {
        version: 1,
        iv: iv.toString("base64"),
        authTag: cipher.getAuthTag().toString("base64"),
        encryptedData: encrypted.toString("base64"),
    };

    return JSON.stringify(payload);
}

export function decryptData(payloadString: string): string {
    const key = getEncryptionKey();

    let payload: EncryptedPayload;

    try {
        payload = JSON.parse(payloadString) as EncryptedPayload;
    } catch {
        throw new Error("[SECURITY] Dados criptografados inválidos.");
    }

    if (
        payload.version !== 1 ||
        typeof payload.iv !== "string" ||
        typeof payload.authTag !== "string" ||
        typeof payload.encryptedData !== "string"
    ) {
        throw new Error("[SECURITY] Formato de criptografia inválido.");
    }

    const iv = Buffer.from(payload.iv, "base64");
    const authTag = Buffer.from(payload.authTag, "base64");

    if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
        throw new Error("[SECURITY] Parâmetros criptográficos inválidos.");
    }

    const decipher = createDecipheriv(ALGORITHM, key, iv);

    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
        decipher.update(
            Buffer.from(payload.encryptedData, "base64")
        ),
        decipher.final(),
    ]);

    return decrypted.toString("utf8");
}
