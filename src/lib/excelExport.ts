import * as XLSX from "xlsx";
import { effectiveFeedback } from "./questionFeedback";
import { isPlaceholderEmail } from "./studentIdentity";
import { PRIORITY_LABELS, isUnreviewed, priorityReviewReason } from "./reviewFlags";

type GradeEntry = { grade: number | null; status: string } | null;

export function exportEvaluationExcel(params: {
    assessmentTitle: string;
    maxTotalScore: number;
    passingPct: number;
    criteria: Array<{ id: string; name: string; maxScore: number; isBonus?: boolean }>;
    submissions: Array<{
        student: { name: string; rut?: string | null; email?: string | null };
        grading: {
            aiTotalScore: number | string;
            aiGrade: number | string | null;
            finalTotalScore: number | string | null;
            finalGrade: number | string | null;
            // 25-nov-2026: la retroalimentación va en el Excel (la del profesor si la editó).
            aiGeneralFeedback?: string | null;
            finalGeneralFeedback?: string | null;
            status: string;
            gradingDetails: Array<{
                rubricCriteriaId: string;
                aiScore: number | string;
                aiFeedback?: string | null;
                finalScore: number | string | null;
                finalFeedback?: string | null;
            }>;
        } | null;
    }>;
}) {
    const { assessmentTitle, maxTotalScore, passingPct, criteria } = params;
    // 25-nov-2026: filas en orden alfabético por alumno, para pasarlas a la planilla del curso.
    const submissions = [...params.submissions].sort((a, b) => a.student.name.localeCompare(b.student.name, "es"));
    const n = (v: number | string | null | undefined) => (v == null ? 0 : Number(v));
    const fmt = (v: number) => Math.round(v * 10) / 10;
    const generalFeedback = (g: NonNullable<(typeof submissions)[number]["grading"]>) =>
        (g.finalGeneralFeedback?.trim() || g.aiGeneralFeedback?.trim() || "");

    // 27-sep-2026: una corrección en PENDING (se reemplazó el archivo y falta
    // volver a corregir) no tiene nota — ver src/lib/gradingReset.ts.
    const gradedSubs = submissions.filter((s) => s.grading !== null && s.grading.status !== "PENDING");

    // ── Sheet 1: Notas detalladas ──────────────────────────────────────────────
    const headers = [
        "Estudiante",
        "RUT",
        ...criteria.map((c) => `${c.name} (/${c.maxScore}${c.isBonus ? " bonus" : ""})`),
        `Total (/${maxTotalScore})`,
        "Nota",
        "Estado",
        // Notas de la IA sin revisar: cerca del 4,0 (28-nov) o con el puntaje máximo (04-dic). Ver reviewFlags.ts.
        "Revisar primero",
        "Retroalimentación general",
    ];

    const STATUS_LABELS: Record<string, string> = {
        PENDING: "Pendiente",
        // 28-nov-2026: antes «Calificado IA»; la nota de la IA es una propuesta.
        AI_GRADED: "Sin revisar (propuesta IA)",
        HUMAN_AUDITED: "Auditado",
        PUBLISHED: "Publicado",
    };

    const dataRows = submissions.map((s) => {
        const g = s.grading && s.grading.status !== "PENDING" ? s.grading : null;
        const criteriaScores = criteria.map((c) => {
            const d = g?.gradingDetails.find((x) => x.rubricCriteriaId === c.id);
            return d != null ? fmt(n(d.finalScore ?? d.aiScore)) : "";
        });
        const total = g ? fmt(n(g.finalTotalScore ?? g.aiTotalScore)) : "";
        const grade = g ? fmt(n(g.finalGrade ?? g.aiGrade)) : "";
        const status = s.grading ? (STATUS_LABELS[s.grading.status] ?? s.grading.status) : "Sin calificar";
        const reason = g
            ? priorityReviewReason({ status: g.status, grade: n(g.finalGrade ?? g.aiGrade), totalScore: n(g.finalTotalScore ?? g.aiTotalScore), maxTotalScore })
            : null;
        const priority = reason ? PRIORITY_LABELS[reason] : "";
        return [s.student.name, s.student.rut ?? "", ...criteriaScores, total, grade, status, priority, g ? generalFeedback(g) : ""];
    });

    // Stats rows
    const statsRows: (string | number)[][] = [];
    if (gradedSubs.length > 0) {
        statsRows.push([]);
        const criteriaAvgs = criteria.map((c) => {
            const scores = gradedSubs
                .map((s) => {
                    const d = s.grading?.gradingDetails.find((x) => x.rubricCriteriaId === c.id);
                    return d != null ? n(d.finalScore ?? d.aiScore) : null;
                })
                .filter((x): x is number => x !== null);
            return scores.length > 0 ? fmt(scores.reduce((a, b) => a + b, 0) / scores.length) : "";
        });
        const totals = gradedSubs.map((s) => n(s.grading!.finalTotalScore ?? s.grading!.aiTotalScore));
        const grades = gradedSubs.map((s) => n(s.grading!.finalGrade ?? s.grading!.aiGrade));
        const avg = (arr: number[]) => fmt(arr.reduce((a, b) => a + b, 0) / arr.length);

        statsRows.push(["Promedio", "", ...criteriaAvgs, avg(totals), avg(grades), ""]);
        statsRows.push(["Máximo", "", ...criteria.map((c) => {
            const scores = gradedSubs.map((s) => {
                const d = s.grading?.gradingDetails.find((x) => x.rubricCriteriaId === c.id);
                return d != null ? n(d.finalScore ?? d.aiScore) : null;
            }).filter((x): x is number => x !== null);
            return scores.length > 0 ? Math.max(...scores) : "";
        }), fmt(Math.max(...totals)), fmt(Math.max(...grades)), ""]);
        statsRows.push(["Mínimo", "", ...criteria.map((c) => {
            const scores = gradedSubs.map((s) => {
                const d = s.grading?.gradingDetails.find((x) => x.rubricCriteriaId === c.id);
                return d != null ? n(d.finalScore ?? d.aiScore) : null;
            }).filter((x): x is number => x !== null);
            return scores.length > 0 ? Math.min(...scores) : "";
        }), fmt(Math.min(...totals)), fmt(Math.min(...grades)), ""]);

        const passing = grades.filter((g) => g >= 4).length;
        statsRows.push([]);
        statsRows.push([`Aprobados: ${passing}/${grades.length} (${Math.round((passing / grades.length) * 100)}%)`, "", "", "", "", "", ""]);
        statsRows.push([`Porcentaje de aprobación configurado: ${passingPct}%`, "", "", "", "", "", ""]);
        const unreviewed = gradedSubs.filter((s) => isUnreviewed(s.grading!.status)).length;
        if (unreviewed > 0) {
            statsRows.push([`Sin revisar: ${unreviewed} de ${gradedSubs.length} notas son propuestas de la IA que ningún profesor ha revisado.`]);
        }
    }

    const aoa = [headers, ...dataRows, ...statsRows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);

    // Column widths
    ws["!cols"] = [
        { wch: 28 },
        { wch: 12 },
        ...criteria.map(() => ({ wch: 16 })),
        { wch: 14 },
        { wch: 10 },
        { wch: 26 },
        { wch: 16 },
        { wch: 80 },
    ];

    // ── Sheet 2: Retroalimentación (25-nov-2026) ───────────────────────────────
    // Una fila por alumno: la retroalimentación general y el comentario de cada
    // pregunta, junto a su puntaje, para devolverla a los alumnos.
    const fbHeaders = [
        "Estudiante",
        "RUT",
        "Correo",
        "Nota",
        "Estado",
        "Retroalimentación general",
        ...criteria.flatMap((c) => [`${c.name} (/${c.maxScore}${c.isBonus ? " bonus" : ""})`, `${c.name} — comentario`]),
    ];
    const fbRows = submissions.map((s) => {
        const g = s.grading && s.grading.status !== "PENDING" ? s.grading : null;
        const perQuestion = criteria.flatMap((c) => {
            const d = g?.gradingDetails.find((x) => x.rubricCriteriaId === c.id);
            return d != null ? [fmt(n(d.finalScore ?? d.aiScore)), effectiveFeedback(d).trim()] : ["", ""];
        });
        return [
            s.student.name,
            s.student.rut ?? "",
            s.student.email && !isPlaceholderEmail(s.student.email) ? s.student.email : "",
            g ? fmt(n(g.finalGrade ?? g.aiGrade)) : "",
            s.grading ? (STATUS_LABELS[s.grading.status] ?? s.grading.status) : "Sin calificar",
            g ? generalFeedback(g) : "",
            ...perQuestion,
        ];
    });
    const wsFb = XLSX.utils.aoa_to_sheet([fbHeaders, ...fbRows]);
    wsFb["!cols"] = [
        { wch: 28 },
        { wch: 12 },
        { wch: 30 },
        { wch: 8 },
        { wch: 26 },
        { wch: 80 },
        ...criteria.flatMap(() => [{ wch: 10 }, { wch: 60 }]),
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Notas");
    XLSX.utils.book_append_sheet(wb, wsFb, "Retroalimentación");
    XLSX.writeFile(wb, `${assessmentTitle} - Notas.xlsx`);
}

export function exportGradebookExcel(params: {
    courseName: string;
    assessments: Array<{ id: string; title: string; maxTotalScore: number }>;
    students: Array<{
        id: string;
        name: string;
        email: string;
        grades: Record<string, GradeEntry>;
        average: number | null;
    }>;
    assessmentAverages: Record<string, number | null>;
    overallAverage: number | null;
}) {
    const { courseName, assessments, students, assessmentAverages, overallAverage } = params;
    const fmt = (v: number | null) => (v == null ? "" : Math.round(v * 10) / 10);

    const headers = [
        "Nombre",
        "Email",
        ...assessments.map((a) => `${a.title} (/${a.maxTotalScore})`),
        "Promedio",
        // 28-nov-2026: cuántas de las notas de la fila son propuestas de la IA sin revisar.
        "Notas sin revisar",
    ];

    const dataRows = students.map((s) => [
        s.name,
        s.email,
        ...assessments.map((a) => {
            const g = s.grades[a.id];
            return g?.grade != null ? fmt(g.grade) : "";
        }),
        fmt(s.average),
        assessments.filter((a) => isUnreviewed(s.grades[a.id]?.status)).length || "",
    ]);

    const avgRow = [
        "Promedio curso",
        "",
        ...assessments.map((a) => fmt(assessmentAverages[a.id] ?? null)),
        fmt(overallAverage),
    ];

    const unreviewed = students.reduce((sum, s) => sum + assessments.filter((a) => isUnreviewed(s.grades[a.id]?.status)).length, 0);
    const noteRows = unreviewed > 0
        ? [[`Sin revisar: ${unreviewed} notas son propuestas de la IA que ningún profesor ha revisado (columna «Notas sin revisar»).`]]
        : [];
    const aoa = [headers, ...dataRows, [], avgRow, ...noteRows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [
        { wch: 28 },
        { wch: 28 },
        ...assessments.map(() => ({ wch: 18 })),
        { wch: 12 },
        { wch: 18 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Libro de Notas");
    XLSX.writeFile(wb, `${courseName} - Libro de Notas.xlsx`);
}
