import {
    compareTexts,
    expectedHits,
    pairwiseAgreement,
    textStats,
    unstableNumbers,
    type Similarity,
    type TextStats,
    type UnstableNumber,
} from "./transcriptionStats";

// 06-nov-2026: resumen de un experimento del laboratorio de transcripción
// (/admin/laboratorio). Un experimento corre el mismo prompt sobre varios
// archivos, N veces cada uno; las métricas se calculan por archivo (el acuerdo
// entre corridas solo tiene sentido dentro de un mismo examen) y después se
// promedian. Lógica pura: la usan la API (lista de experimentos) y la pantalla.

export interface LabRunData {
    id: string;
    fileId: string | null;
    fileName: string;
    runIndex: number;
    status: string;
    errorMessage: string | null;
    text: string | null;
    truncated: boolean;
    modelUsed: string | null;
    promptTokens: number;
    completionTokens: number;
    cacheReadTokens: number;
    costUsd: number | null;
    seconds: number;
}

export interface LabFileRef {
    id: string;
    referenceText: string | null;
    expectedValues: string | null;
}

export function parseExpected(text: string | null | undefined): string[] {
    return (text ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
}

type OkRun = LabRunData & { text: string };

export interface FileSummary {
    fileId: string | null;
    fileName: string;
    runs: LabRunData[];
    okRuns: OkRun[];
    failed: number;
    stats: TextStats[];
    agreement: Similarity | null;
    unstable: UnstableNumber[];
    // Por corrida correcta, en el orden de okRuns; null si el archivo no tiene referencia.
    reference: Similarity[] | null;
    expected: { found: number; total: number }[] | null;
    expectedValues: string[];
}

export interface ExperimentSummary {
    files: FileSummary[];
    totalRuns: number;
    okRuns: number;
    failed: number;
    // Promedio entre archivos con 2 corridas o más.
    agreementNumbers: number | null;
    agreementLines: number | null;
    unstableTotal: number | null;
    // Promedio entre corridas de archivos con referencia.
    referenceNumbers: number | null;
    referenceLines: number | null;
    expectedFound: number;
    expectedTotal: number;
    marksMean: number | null;
    costTotal: number;
    costPerRun: number | null;
    // 06-nov-2026: tokens de todas las corridas (también las fallidas, que igual se cobran).
    promptTokens: number;
    completionTokens: number;
    secondsMean: number | null;
    outputMean: number | null;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function summarizeFile(runs: LabRunData[], file: LabFileRef | undefined): FileSummary {
    const sorted = [...runs].sort((a, b) => a.runIndex - b.runIndex);
    const okRuns = sorted.filter((r): r is OkRun => r.status === "ok" && typeof r.text === "string");
    const texts = okRuns.map((r) => r.text);
    const reference = file?.referenceText?.trim() ? file.referenceText : null;
    const expectedValues = parseExpected(file?.expectedValues);
    return {
        fileId: sorted[0]?.fileId ?? null,
        fileName: sorted[0]?.fileName ?? "",
        runs: sorted,
        okRuns,
        failed: sorted.length - okRuns.length,
        stats: texts.map(textStats),
        agreement: pairwiseAgreement(texts),
        unstable: unstableNumbers(texts),
        reference: reference ? texts.map((t) => compareTexts(reference, t)) : null,
        expected: expectedValues.length
            ? texts.map((t) => {
                  const hits = expectedHits(t, expectedValues);
                  return { found: hits.filter((h) => h.found).length, total: hits.length };
              })
            : null,
        expectedValues,
    };
}

/** Métricas de un archivo dentro de un experimento, sin textos: para comparar experimentos en /admin/laboratorio/resultados. */
export interface FileMetrics {
    key: string;
    fileName: string;
    okRuns: number;
    failed: number;
    agreementNumbers: number | null;
    referenceNumbers: number | null;
    expectedPct: number | null;
    marksMean: number | null;
    promptTokens: number;
    completionTokens: number;
}

export function fileMetrics(s: FileSummary): FileMetrics {
    const found = s.expected?.reduce((n, e) => n + e.found, 0) ?? 0;
    const total = s.expected?.reduce((n, e) => n + e.total, 0) ?? 0;
    return {
        key: s.fileId ?? `nombre:${s.fileName}`,
        fileName: s.fileName,
        okRuns: s.okRuns.length,
        failed: s.failed,
        agreementNumbers: s.agreement?.numbers ?? null,
        referenceNumbers: s.reference ? mean(s.reference.map((r) => r.numbers)) : null,
        expectedPct: total ? found / total : null,
        marksMean: mean(s.stats.map((x) => x.dudoso + x.ilegible)),
        promptTokens: s.runs.reduce((n, r) => n + r.promptTokens, 0),
        completionTokens: s.runs.reduce((n, r) => n + r.completionTokens, 0),
    };
}

export function summarizeExperiment(runs: LabRunData[], files: LabFileRef[]): ExperimentSummary {
    const byFile = new Map<string, LabRunData[]>();
    for (const r of runs) {
        const key = r.fileId ?? `nombre:${r.fileName}`;
        byFile.set(key, [...(byFile.get(key) ?? []), r]);
    }
    const fileMap = new Map(files.map((f) => [f.id, f]));
    const summaries = [...byFile.values()].map((rs) => summarizeFile(rs, rs[0].fileId ? fileMap.get(rs[0].fileId) : undefined));

    const withAgreement = summaries.filter((s) => s.agreement);
    const withReference = summaries.flatMap((s) => s.reference ?? []);
    const allOk = summaries.flatMap((s) => s.okRuns);
    const costs = runs.map((r) => r.costUsd ?? 0);
    return {
        files: summaries,
        totalRuns: runs.length,
        okRuns: allOk.length,
        failed: runs.length - allOk.length,
        agreementNumbers: mean(withAgreement.map((s) => s.agreement!.numbers)),
        agreementLines: mean(withAgreement.map((s) => s.agreement!.lines)),
        unstableTotal: withAgreement.length ? withAgreement.reduce((n, s) => n + s.unstable.length, 0) : null,
        referenceNumbers: mean(withReference.map((r) => r.numbers)),
        referenceLines: mean(withReference.map((r) => r.lines)),
        expectedFound: summaries.reduce((n, s) => n + (s.expected?.reduce((m, e) => m + e.found, 0) ?? 0), 0),
        expectedTotal: summaries.reduce((n, s) => n + (s.expected?.reduce((m, e) => m + e.total, 0) ?? 0), 0),
        marksMean: mean(summaries.flatMap((s) => s.stats.map((x) => x.dudoso + x.ilegible))),
        costTotal: costs.reduce((a, b) => a + b, 0),
        costPerRun: mean(runs.filter((r) => r.status === "ok").map((r) => r.costUsd ?? 0)),
        promptTokens: runs.reduce((n, r) => n + r.promptTokens, 0),
        completionTokens: runs.reduce((n, r) => n + r.completionTokens, 0),
        secondsMean: mean(allOk.map((r) => r.seconds)),
        outputMean: mean(allOk.map((r) => r.completionTokens)),
    };
}
