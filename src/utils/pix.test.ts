import { describe, expect, it } from "vitest";
import {
    buildPixPayload,
    crc16,
    DEFAULT_DONATION,
    field,
    parseAmount,
} from "./pix.js";

describe("buildPixPayload", () => {
    it("usa o valor padrão quando nenhum valor é informado", () => {
        expect(buildPixPayload()).toBe(buildPixPayload(DEFAULT_DONATION));
    });

    it("gera um BR Code válido com a chave Pix do Orbit", () => {
        const payload = buildPixPayload();

        expect(payload.startsWith("000201")).toBe(true);
        expect(payload).toContain("3bc32f44-5632-4caf-ba79-113c7ccd0793");
    });

    it("inclui o valor com duas casas decimais", () => {
        expect(buildPixPayload(10)).toContain("540510.00");
    });

    it("termina com o CRC16 válido do restante do payload", () => {
        const payload = buildPixPayload(25.5);
        const body = payload.slice(0, -4);
        const crc = payload.slice(-4);

        expect(payload.endsWith(`6304${crc}`)).toBe(true);
        expect(crc16(body)).toBe(crc);
    });
});

describe("parseAmount", () => {
    it("aceita vírgula como separador decimal", () => {
        expect(parseAmount("25,50")).toBe(25.5);
    });

    it("aceita ponto como separador decimal", () => {
        expect(parseAmount("10.00")).toBe(10);
    });

    it("arredonda para duas casas decimais", () => {
        expect(parseAmount("10.999")).toBe(11);
    });

    it("retorna NaN para valor inválido", () => {
        expect(parseAmount("abc")).toBeNaN();
    });
});

describe("field", () => {
    it("prefixa o valor com o id e o tamanho em duas casas", () => {
        expect(field("00", "br.gov.bcb.pix")).toBe("0014br.gov.bcb.pix");
    });
});
