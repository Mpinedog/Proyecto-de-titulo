import { describe, expect, it } from "vitest";
import { fileMetrics, summarizeExperiment, type LabRunData } from "./transcriptionLab";

function run(fileId: string, runIndex: number, text: string | null, extra: Partial<LabRunData> = {}): LabRunData {
    return {
        id: `${fileId}-${runIndex}`,
        fileId,
        fileName: `${fileId}.pdf`,
        runIndex,
        status: text === null ? "error" : "ok",
        errorMessage: text === null ? "503" : null,
        text,
        truncated: false,
        modelUsed: "gemini-3.6-flash",
        promptTokens: 1000,
        completionTokens: 500,
        cacheReadTokens: 0,
        costUsd: text === null ? null : 0.01,
        seconds: 10,
        ...extra,
    };
}

describe("summarizeExperiment", () => {
    it("calcula por archivo y promedia entre archivos", () => {
        const runs = [
            run("a", 1, "x = 1/2 [dudoso]"),
            run("a", 2, "x = 1/4"),
            run("b", 1, "y = 3"),
            run("b", 2, "y = 3"),
            run("b", 3, null),
        ];
        const s = summarizeExperiment(runs, [
            { id: "a", referenceText: "x = 1/2", expectedValues: "x=1/2\nz" },
            { id: "b", referenceText: null, expectedValues: null },
        ]);
        expect(s.files).toHaveLength(2);
        expect(s.totalRuns).toBe(5);
        expect(s.failed).toBe(1);
        // a: números ["1/2"] vs ["1/4"] = 0; b: 1 → promedio 0,5.
        expect(s.agreementNumbers).toBeCloseTo(0.5);
        expect(s.unstableTotal).toBe(2);
        // Referencia solo en a: corrida 1 = 1, corrida 2 = 0.
        expect(s.referenceNumbers).toBeCloseTo(0.5);
        expect(s.expectedFound).toBe(1);
        expect(s.expectedTotal).toBe(4);
        expect(s.costTotal).toBeCloseTo(0.04);
        expect(s.costPerRun).toBeCloseTo(0.01);
        expect(s.promptTokens).toBe(5000);
        expect(s.completionTokens).toBe(2500);
    });

    it("resume cada archivo sin textos para comparar experimentos", () => {
        const s = summarizeExperiment(
            [run("a", 1, "x = 1/2 [dudoso]"), run("a", 2, "x = 1/4"), run("a", 3, null)],
            [{ id: "a", referenceText: "x = 1/2", expectedValues: "x=1/2\nz" }],
        );
        const m = fileMetrics(s.files[0]);
        expect(m).toMatchObject({ key: "a", okRuns: 2, failed: 1, agreementNumbers: 0 });
        expect(m.referenceNumbers).toBeCloseTo(0.5);
        expect(m.expectedPct).toBeCloseTo(0.25);
        expect(m.marksMean).toBeCloseTo(0.5);
    });

    it("agrupa por nombre las corridas de un archivo borrado", () => {
        const s = summarizeExperiment([run("a", 1, "1", { fileId: null }), run("a", 2, "1", { fileId: null })], []);
        expect(s.files).toHaveLength(1);
        expect(s.agreementNumbers).toBe(1);
    });
});
