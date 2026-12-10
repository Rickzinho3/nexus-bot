export const PIX_KEY = "3bc32f44-5632-4caf-ba79-113c7ccd0793";
export const PIX_RECEIVER_NAME = "José Henrique Ferreira De Souza";
export const PIX_RECEIVER_CITY = "Satubinha";
export const DEFAULT_DONATION = 25;
export const MIN_DONATION = 1;
export const MAX_DONATION = 100000;

export function field(id: string, value: string): string {
    const length = value.length.toString().padStart(2, "0");
    return `${id}${length}${value}`;
}

export function crc16(payload: string): string {
    let crc = 0xffff;
    for (let i = 0; i < payload.length; i++) {
        crc ^= payload.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) {
            crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) : crc << 1;
        }
    }
    return (crc & 0xffff).toString(16).toUpperCase().padStart(4, "0");
}

export function buildPixPayload(amount: number = DEFAULT_DONATION): string {
    const gui = field("00", "br.gov.bcb.pix");
    const key = field("01", PIX_KEY);
    const merchantAccount = field("26", gui + key);
    const txId = field("62", field("05", "***"));

    let payload = field("00", "01");
    payload += field("01", "11");
    payload += merchantAccount;
    payload += field("52", "0000");
    payload += field("53", "986");
    if (amount >= MIN_DONATION) {
        payload += field("54", amount.toFixed(2));
    }
    payload += field("58", "BR");
    payload += field("59", PIX_RECEIVER_NAME);
    payload += field("60", PIX_RECEIVER_CITY);
    payload += txId;
    payload += "6304";
    payload += crc16(payload);

    return payload;
}

export function parseAmount(raw: string): number {
    const cleaned = raw.replace(/[^\d.,]/g, "").replace(",", ".");
    const value = parseFloat(cleaned);
    if (Number.isNaN(value)) {
        return NaN;
    }
    return Math.round(value * 100) / 100;
}
