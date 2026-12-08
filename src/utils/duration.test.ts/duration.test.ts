import { describe, expect, it } from "vitest";
import { formatDuration } from "./duration.js";

describe("formatDuration", () => {
    it("formata segundos quando a duração é menor que 1min", () => {
        expect(formatDuration(0)).toBe("0s");
        expect(formatDuration(30_000)).toBe("30s");
        expect(formatDuration(59_999)).toBe("59s");
    });

    it("formata minutos quando a duração é menor que 1h", () => {
        expect(formatDuration(60_000)).toBe("1min");
        expect(formatDuration(25 * 60_000)).toBe("25min");
    });

    it("formata horas e minutos quando a duração é 1h ou mais", () => {
        expect(formatDuration(3_600_000)).toBe("1h 0min");
        expect(formatDuration((3 * 60 + 45) * 60_000)).toBe("3h 45min");
    });
});
