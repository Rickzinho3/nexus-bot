import { describe, expect, it } from "vitest";
import { normalizePhoneNumber, parseAddMemberNumber } from "./addmember.js";

describe("normalizePhoneNumber", () => {
    it("remove tudo que não for dígito e junta os argumentos", () => {
        expect(normalizePhoneNumber(["55", "11999999999"])).toBe(
            "5511999999999",
        );
        expect(normalizePhoneNumber(["+55 (11) 99999-9999"])).toBe(
            "5511999999999",
        );
    });
});

describe("parseAddMemberNumber", () => {
    it("monta o JID para números de 10 a 15 dígitos", () => {
        expect(parseAddMemberNumber(["55", "11999999999"])).toBe(
            "5511999999999@s.whatsapp.net",
        );
        expect(parseAddMemberNumber(["5511999999999"])).toBe(
            "5511999999999@s.whatsapp.net",
        );
    });

    it("retorna null para números curtos ou longos demais", () => {
        expect(parseAddMemberNumber(["123"])).toBeNull();
        expect(parseAddMemberNumber(["1234567890123456"])).toBeNull();
        expect(parseAddMemberNumber([])).toBeNull();
    });
});
