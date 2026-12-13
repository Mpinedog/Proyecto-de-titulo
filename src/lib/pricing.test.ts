import { describe, expect, it } from "vitest";
import { estimateCostUsd, getModel, pricePeriods, pricingAt } from "./models";

// 13-dic-2026: precios por fecha. Google sube Gemini 3.6 y 3.8 Flash (y los
// identificadores que atiende con ellos, 3.5 y 3.7 Flash) a $1,50 / $7,50 desde
// el 1-ene-2027; cada llamada se cobra con el precio de cuando ocurrió.
const FLASH = ["gemini-3.5-flash", "gemini-3.6-flash", "gemini-3.7-flash", "gemini-3.8-flash"];
const BEFORE = new Date("2026-12-31T23:59:59Z");
const AFTER = new Date("2027-01-01T00:00:00Z");

describe("precios por fecha", () => {
    it("los Gemini Flash cuestan 0,75 / 3,75 en 2026 y 1,50 / 7,50 desde 2027", () => {
        for (const id of FLASH) {
            const model = getModel(id)!;
            expect(pricingAt(model, BEFORE)).toEqual({ input: 0.75, output: 3.75, cacheWrite: 0.75, cacheRead: 0.075 });
            expect(pricingAt(model, AFTER)).toEqual({ input: 1.5, output: 7.5, cacheWrite: 1.5, cacheRead: 0.15 });
        }
    });

    it("un modelo sin cambios programados usa siempre su precio", () => {
        const sonnet = getModel("claude-sonnet-4-6")!;
        expect(pricingAt(sonnet, AFTER)).toEqual(sonnet.pricing);
        expect(pricingAt(sonnet, "2030-01-01")).toEqual(sonnet.pricing);
    });

    it("estimateCostUsd usa la fecha de la llamada", () => {
        const usage = { promptTokens: 1_000_000, completionTokens: 1_000_000 };
        expect(estimateCostUsd("gemini-3.6-flash", { ...usage, createdAt: BEFORE })).toBeCloseTo(4.5, 10);
        expect(estimateCostUsd("gemini-3.6-flash", { ...usage, createdAt: AFTER.toISOString() })).toBeCloseTo(9, 10);
    });

    it("los tramos cubren todo el tiempo y cortan en cada cambio", () => {
        const periods = pricePeriods();
        expect(periods[0].from).toBeNull();
        expect(periods[periods.length - 1].to).toBeNull();
        for (let i = 1; i < periods.length; i++) {
            expect(periods[i].from?.getTime()).toBe(periods[i - 1].to?.getTime());
        }
        expect(periods.some((p) => p.from?.getTime() === AFTER.getTime())).toBe(true);
    });

    it("dentro de cada tramo el precio de todos los modelos es constante", () => {
        for (const period of pricePeriods()) {
            const start = period.from ?? new Date("2000-01-01T00:00:00Z");
            const end = new Date((period.to ?? new Date("2100-01-01T00:00:00Z")).getTime() - 1);
            for (const id of FLASH) {
                const model = getModel(id)!;
                expect(pricingAt(model, start)).toEqual(pricingAt(model, end));
            }
        }
    });
});
