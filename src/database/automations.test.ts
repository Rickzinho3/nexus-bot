import { describe, expect, it } from "vitest";
import { automationMatches } from "./automations.js";

describe("automationMatches", () => {
    it("contains casa palavra inteira, sem acento/caixa", () => {
        const rule = { trigger: "preço", matchMode: "contains" as const };
        expect(automationMatches(rule, "Qual o PRECO disso?")).toBe(true);
        expect(automationMatches(rule, "preços altos")).toBe(false);
    });
    it("starts_with só no começo", () => {
        const rule = { trigger: "oi", matchMode: "starts_with" as const };
        expect(automationMatches(rule, "Oi, tudo bem?")).toBe(true);
        expect(automationMatches(rule, "fala oi")).toBe(false);
    });
    it("exact exige a mensagem inteira", () => {
        const rule = { trigger: "link", matchMode: "exact" as const };
        expect(automationMatches(rule, " Link ")).toBe(true);
        expect(automationMatches(rule, "manda o link")).toBe(false);
    });
});
