import { describe, expect, it } from "vitest";
import { parseToggleArg } from "./antilink.js";

describe("parseToggleArg", () => {
    it("interpreta on como true", () => {
        expect(parseToggleArg("on")).toBe(true);
        expect(parseToggleArg("ON")).toBe(true);
        expect(parseToggleArg(" on ")).toBe(true);
    });

    it("interpreta off como false", () => {
        expect(parseToggleArg("off")).toBe(false);
        expect(parseToggleArg("OFF")).toBe(false);
    });

    it("retorna null sem argumento ou com argumento inválido", () => {
        expect(parseToggleArg(undefined)).toBeNull();
        expect(parseToggleArg("ligar")).toBeNull();
        expect(parseToggleArg("")).toBeNull();
    });
});
