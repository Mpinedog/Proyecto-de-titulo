"use client";
import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Clock, ArrowLeft, Brain, Check, Eye, History, Pencil, RefreshCw, Save, Trash2, Upload, Download, FileText, X, BarChart2, Inbox, AlertCircle, ClipboardCheck, Send } from "lucide-react";
import { Card, Button, Modal, PageHeader, StatCard } from "@/components/common";
import { DEFAULT_PASSING_PCT, percentageToGrade, rubricBonusTotal, rubricMaxTotal } from "@/lib/grading";
import { exportEvaluationExcel } from "@/lib/excelExport";
import { reportActivity } from "@/lib/activityClient";
import { formatDuration } from "@/lib/duration";
import { PRIORITY_HELP, PRIORITY_LABELS, priorityReviewReason, type PriorityReason } from "@/lib/reviewFlags";
import { uploadPautaFile } from "@/lib/uploadClient";
import { effortLabel, getModel, modelBadgeClass, modelLabel, modelsByProvider, pricingAt, thinkingLabel, type Provider } from "@/lib/models";
import { GRADABLE_ACCEPT, isGradableFileName } from "@/lib/uploadFormats";
import { effectiveFeedback } from "@/lib/questionFeedback";
import { AnalyticsTab } from "./AnalyticsTab";

// 28-ago-2026: sin OCR, "¿se puede calificar?" ahora depende de si el
// archivo de la entrega es un formato soportado.
// 30-ago-2026: se suma PDF (Claude lo procesa nativo, ver src/lib/grader.ts).
function isGradableFile(fileUrl: string | null | undefined): boolean {
    return isGradableFileName(fileUrl);
}

type RubricCriteria = {
    id: string;
    name: string;
    maxScore: string | number;
    description: string | null;
    referenceAnswer: string | null;
    isBonus?: boolean;
};

type GradingDetail = {
    id: string;
    rubricCriteriaId: string;
    aiScore: string | number;
    aiFeedback: string;
    finalScore: string | number | null;
    finalFeedback?: string | null;
    rubricCriteria: { id: string; name: string; maxScore: string | number };
};

type Grading = {
    id: string;
    aiTotalScore: string | number;
    aiGrade: string | number | null;
    finalGrade: string | number | null;
    finalTotalScore: string | number | null;
    aiGeneralFeedback: string;
    finalGeneralFeedback: string | null;
    status: string;
    confidenceScore: number;
    gradingDetails: GradingDetail[];
};

type RubricTemplateCriteria = {
    id: string;
    name: string;
    description: string | null;
    maxScore: string | number;
    referenceAnswer: string | null;
    order: number;
};

type RubricTemplate = {
    id: string;
    name: string;
    description: string | null;
    createdAt: string;
    criteria: RubricTemplateCriteria[];
};

type GradingVersionDetail = {
    id: string;
    score: number;
    feedback: string;
    rubricCriteria: { id: string; name: string; maxScore: number };
};

type GradingVersion = {
    id: string;
    versionNumber: number;
    modelUsed: string;
    systemPrompt: string | null;
    temperature: number | null;
    // Versiones anteriores al Router por asignatura (27-sep-2026).
    examType: string | null;
    subjectCategory: string | null;
    thinkingMode: string | null;
    effort: string | null;
    routingPolicy: { label: string } | null;
    totalScore: number;
    grade: number | null;
    generalFeedback: string;
    confidenceScore: number;
    promptTokens: number;
    completionTokens: number;
    executionTimeMs: number;
    createdAt: string;
    auditedTotalScore: number | string | null;
    auditedGrade: number | string | null;
    auditedStatus: string | null;
    // 27-nov-2026: transcripción usada (null = corrección en un paso).
    transcriptionUsed: string | null;
    transcriptionEdited: boolean;
    traces: { agentRole: string; chainOfThought: string | null; thinking: string | null; notes: string | null }[];
    details: GradingVersionDetail[];
};

// Fila de la tabla de ruteo (GET /api/routing-policies).
type RoutingPolicyView = {
    id: string;
    subject: string;
    label: string;
    model: string;
    modelLabel: string;
    thinking: string;
    effort: string | null;
    temperature: number | null;
    guidance: string;
    twoStep: boolean;
    tools: boolean;
    source: string;
};

type Submission = {
    id: string;
    student: { id: string; name: string };
    fileUrl: string | null;
    submittedAt: string;
    grading: Grading | null;
};

// 27-nov-2026: trabajo de corrección por lotes en el servidor (src/lib/gradingJobs.ts).
type GradingJobView = {
    id: string;
    status: "running" | "done" | "cancelled" | "stopped";
    stopReason: string | null;
    total: number;
    counts: { pending: number; running: number; done: number; error: number; cancelled: number };
    running: string[];
    errors: Array<{ submissionId: string; studentName: string; error: string }>;
};

type CorrectionTimingView = {
    count: number;
    avgMs: number | null;
    totalMs: number;
    estimateAvgMs: number;
    estimateSource: "evaluacion" | "general" | "referencia";
};

type Assessment = {
    id: string;
    courseId: string;
    title: string;
    description: string | null;
    maxTotalScore: string | number;
    rubricFileUrl: string | null;
    subjectCategory: string | null;
    subjectCategorySource: string | null;
    subjectCategoryReason: string | null;
    aiTemperature: number | null;
    aiPassingPct: number | null;
    aiSystemPrompt: string | null;
    aiExtraContext: string | null;
    aiModel: string | null;
    course: { id: string; name: string };
    rubricCriteria: RubricCriteria[];
};

type CriteriaForm = {
    tempId: string;
    name: string;
    maxScore: number | "";
    description: string;
    referenceAnswer: string;
    isBonus: boolean;
};

function num(val: string | number | null | undefined): number {
    return val == null ? 0 : Number(val);
}

function numFmt(n: number): string {
    return n.toFixed(1);
}

function avg(nums: number[]): number {
    return nums.length === 0 ? 0 : nums.reduce((a, b) => a + b, 0) / nums.length;
}

function getDetailScore(grading: Grading | null, rubricCriteriaId: string): number | null {
    if (!grading?.gradingDetails) return null;
    const d = grading.gradingDetails.find((x) => x.rubricCriteriaId === rubricCriteriaId);
    return d != null ? num(d.aiScore) : null;
}

function statusLabel(status: string) {
    const m: Record<string, string> = {
        PENDING: "Pendiente", AI_GRADED: "Por revisar", HUMAN_AUDITED: "Revisado", PUBLISHED: "Publicado",
    };
    return m[status] ?? status;
}

function statusClass(status: string) {
    if (status === "AI_GRADED") return "bg-warning-subtle text-warning";
    if (status === "HUMAN_AUDITED") return "bg-info-subtle text-info";
    if (status === "PUBLISHED") return "bg-success-subtle text-success";
    return "bg-secondary-subtle text-secondary";
}

export default function EvaluacionDetallePage({ params }: { params: Promise<{ evaluationId: string }> }) {
    const { evaluationId } = use(params);

    const [tab, setTab] = useState<"resultados" | "rubrica" | "config" | "analitica">("resultados");
    // 27-sep-2026: ?tab=rubrica|config abre esa pestaña (enlaces desde la
    // consola de auditoría, donde la pauta y el prompt ya no se editan).
    // En un efecto y no en el valor inicial, para no desajustar la hidratación.
    useEffect(() => {
        const requested = new URLSearchParams(window.location.search).get("tab");
        if (requested === "rubrica" || requested === "config" || requested === "analitica") {
            void Promise.resolve().then(() => setTab(requested));
        }
    }, []);
    const [assessment, setAssessment] = useState<Assessment | null>(null);
    const [submissions, setSubmissions] = useState<Submission[]>([]);
    const [loading, setLoading] = useState(true);

    const [criteriaList, setCriteriaList] = useState<CriteriaForm[]>([]);
    const [isSaving, setIsSaving] = useState(false);
    const [uploadingRubric, setUploadingRubric] = useState(false);
    const [pautaWarning, setPautaWarning] = useState<string | null>(null);
    // 11-oct-2026: aviso informativo (p. ej. la pauta se leyó con un modelo de respaldo).
    const [pautaNotice, setPautaNotice] = useState<string | null>(null);
    // 27-nov-2026: "Calificar todo" encola las entregas en el servidor; acá
    // solo se muestra el progreso (se puede cerrar la página).
    const [job, setJob] = useState<GradingJobView | null>(null);
    const [jobStarting, setJobStarting] = useState(false);
    // Trabajo que se vio corriendo en esta visita: su resumen se muestra al terminar.
    const [watchedJobId, setWatchedJobId] = useState<string | null>(null);
    const [dismissedJobId, setDismissedJobId] = useState<string | null>(null);
    const lastJobProgress = useRef(-1);
    const rubricInputRef = useRef<HTMLInputElement>(null);

    // AI config state. 27-sep-2026: el modelo y la temperatura vacíos ("" /
    // useSubjectTemperature) significan "según la asignatura" (tabla de ruteo).
    const [policies, setPolicies] = useState<RoutingPolicyView[]>([]);
    // 27-sep-2026: tiempos de corrección con IA de esta evaluación (registro de ejecuciones).
    const [timing, setTiming] = useState<CorrectionTimingView | null>(null);
    // Qué proveedores tienen clave API configurada en el servidor (solo sí/no).
    const [providerKeys, setProviderKeys] = useState<Partial<Record<Provider, boolean>>>({});
    const [subjectCategory, setSubjectCategory] = useState<string>("");
    const [showGuidance, setShowGuidance] = useState(false);
    const [useSubjectTemperature, setUseSubjectTemperature] = useState(true);
    const [aiTemperature, setAiTemperature] = useState<number>(0.1);
    const [aiPassingPct, setAiPassingPct] = useState<number>(DEFAULT_PASSING_PCT);
    const [aiSystemPrompt, setAiSystemPrompt] = useState<string>("");
    const [aiExtraContext, setAiExtraContext] = useState<string>("");
    const [aiModel, setAiModel] = useState<string>("");
    const [isSavingConfig, setIsSavingConfig] = useState(false);
    const [gradingRows, setGradingRows] = useState<Record<string, boolean>>({});

    // Inline row editing
    const [editingRow, setEditingRow] = useState<string | null>(null); // submissionId
    const [rowScores, setRowScores] = useState<Record<string, number>>({}); // rubricCriteriaId → score
    const [rowStatus, setRowStatus] = useState<"HUMAN_AUDITED" | "PUBLISHED">("HUMAN_AUDITED");
    const [rowSaving, setRowSaving] = useState(false);

    // Quick-edit modal state
    const [editSub, setEditSub] = useState<Submission | null>(null);
    const [editGrade, setEditGrade] = useState(4.0);
    const [editFeedback, setEditFeedback] = useState("");
    const [editStatus, setEditStatus] = useState<"HUMAN_AUDITED" | "PUBLISHED">("HUMAN_AUDITED");
    const [editSaving, setEditSaving] = useState(false);
    const [editCriteriaScores, setEditCriteriaScores] = useState<Record<string, number>>({}); // gradingDetailId → score

    // View submission + feedback modal (Feature 1)
    const [viewSub, setViewSub] = useState<Submission | null>(null);

    // Rubric template state (Feature 2)
    const [templates, setTemplates] = useState<RubricTemplate[]>([]);
    const [showLoadTemplate, setShowLoadTemplate] = useState(false);
    const [showSaveTemplate, setShowSaveTemplate] = useState(false);
    const [templateName, setTemplateName] = useState("");
    const [templateSaving, setTemplateSaving] = useState(false);

    // Version history state
    const [historySub, setHistorySub] = useState<Submission | null>(null);
    const [historyVersions, setHistoryVersions] = useState<GradingVersion[]>([]);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [expandedVersionId, setExpandedVersionId] = useState<string | null>(null);

    const loadData = useCallback(async () => {
        setLoading(true);
        const [evalRes, subRes, policiesRes] = await Promise.all([
            fetch(`/api/evaluations/${evaluationId}`),
            fetch(`/api/records?assessmentId=${evaluationId}`),
            fetch("/api/routing-policies"),
        ]);
        const evalData = await evalRes.json() as { success: boolean; evaluation: Assessment; timing?: CorrectionTimingView };
        const subData = await subRes.json() as { success: boolean; submissions?: Submission[]; records?: Submission[] };
        const policiesData = await policiesRes.json().catch(() => null) as { success: boolean; policies?: RoutingPolicyView[]; providerKeys?: Partial<Record<Provider, boolean>> } | null;
        if (policiesData?.success) {
            setPolicies(policiesData.policies ?? []);
            setProviderKeys(policiesData.providerKeys ?? {});
        }

        if (evalData.success) {
            setTiming(evalData.timing ?? null);
            const ev = evalData.evaluation;
            setAssessment(ev);
            setCriteriaList(
                ev.rubricCriteria.map((c) => ({
                    tempId: c.id,
                    name: c.name,
                    maxScore: num(c.maxScore),
                    description: c.description ?? "",
                    referenceAnswer: c.referenceAnswer ?? "",
                    isBonus: c.isBonus === true,
                })),
            );
            setSubjectCategory(ev.subjectCategory ?? "");
            setUseSubjectTemperature(ev.aiTemperature == null);
            if (ev.aiTemperature != null) setAiTemperature(ev.aiTemperature);
            setAiPassingPct(ev.aiPassingPct ?? DEFAULT_PASSING_PCT);
            setAiSystemPrompt(ev.aiSystemPrompt ?? "");
            setAiExtraContext(ev.aiExtraContext ?? "");
            // Ids antiguos (p. ej. el snapshot con fecha de Haiku) se muestran con su id del catálogo.
            setAiModel(ev.aiModel ? (getModel(ev.aiModel)?.id ?? ev.aiModel) : "");
        }
        if (subData.success) {
            setSubmissions(subData.submissions ?? subData.records ?? []);
        }
        setLoading(false);
    }, [evaluationId]);

    useEffect(() => { void loadData(); }, [loadData]);

    // Refresca solo la tabla de entregas (sin el spinner de página completa).
    const refreshSubmissions = useCallback(async () => {
        const res = await fetch(`/api/records?assessmentId=${evaluationId}`).catch(() => null);
        const data = await res?.json().catch(() => null) as { success: boolean; submissions?: Submission[]; records?: Submission[] } | null;
        if (data?.success) setSubmissions(data.submissions ?? data.records ?? []);
    }, [evaluationId]);

    const loadJob = useCallback(async () => {
        const res = await fetch(`/api/evaluations/${evaluationId}/grading-jobs`).catch(() => null);
        const data = await res?.json().catch(() => null) as { success: boolean; job: GradingJobView | null } | null;
        if (!data?.success) return;
        setJob(data.job);
        if (data.job?.status === "running") setWatchedJobId(data.job.id);
    }, [evaluationId]);

    useEffect(() => { void Promise.resolve().then(loadJob); }, [loadJob]);

    // Mientras corre, se consulta el progreso cada 4 s.
    useEffect(() => {
        if (job?.status !== "running") return;
        const timer = setInterval(() => { void loadJob(); }, 4000);
        return () => clearInterval(timer);
    }, [job?.status, loadJob]);

    // Cada vez que termina una entrega (o el trabajo), se refresca la tabla.
    const jobProgress = job ? job.counts.done + job.counts.error + job.counts.cancelled : -1;
    useEffect(() => {
        if (lastJobProgress.current !== -1 && jobProgress !== lastJobProgress.current) void refreshSubmissions();
        lastJobProgress.current = jobProgress;
    }, [jobProgress, refreshSubmissions]);

    // 09-sep-2026: vuelven a estar en uso — al subir la pauta, la IA propone
    // esta lista automáticamente (ver uploadPauta/pautaStructure.ts); estas
    // funciones son las que dejan al profesor corregirla/completarla a mano
    // en la pestaña "Rúbrica" antes de guardar. Ya no definen CÓMO se
    // corrige (eso lo sigue haciendo la IA leyendo la pauta completa) — solo
    // fijan las preguntas para el desglose por pregunta y la tabla de
    // resultados.
    function addBlankCriterion() {
        setCriteriaList((prev) => [
            ...prev,
            { tempId: `new-${Date.now()}-${prev.length}`, name: "", maxScore: "", description: "", referenceAnswer: "", isBonus: false },
        ]);
    }

    function updateCriterion(tempId: string, patch: Partial<CriteriaForm>) {
        setCriteriaList((prev) => prev.map((c) => (c.tempId === tempId ? { ...c, ...patch } : c)));
    }

    function removeCriterion(tempId: string) {
        setCriteriaList((prev) => prev.filter((c) => c.tempId !== tempId));
    }

    async function saveRubric() {
        if (criteriaList.length === 0) { alert("Define al menos un criterio."); return; }
        const invalid = criteriaList.some((c) => !c.name.trim() || !c.maxScore || Number(c.maxScore) <= 0);
        if (invalid) { alert("Cada criterio necesita un nombre y un puntaje máximo mayor que 0."); return; }
        if (criteriaList.every((c) => c.isBonus)) { alert("Al menos una pregunta tiene que contar para el puntaje máximo (no todas pueden ser bonus)."); return; }
        setIsSaving(true);
        const res = await fetch(`/api/evaluations/${evaluationId}/rubric`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ criterios: criteriaList.map((c) => ({ name: c.name, maxScore: Number(c.maxScore), description: c.description || null, referenceAnswer: c.referenceAnswer || null, isBonus: c.isBonus })) }),
        });
        const result = await res.json() as { success: boolean; evaluation?: Assessment; error?: string };
        if (!result.success) { alert(result.error ?? "Error al guardar rúbrica."); }
        else if (result.evaluation) {
            // Preserve course and other fields the rubric endpoint doesn't return
            setAssessment((prev) => prev ? { ...prev, rubricCriteria: result.evaluation!.rubricCriteria } : prev);
            setCriteriaList(result.evaluation.rubricCriteria.map((c) => ({ tempId: c.id, name: c.name, maxScore: num(c.maxScore), description: c.description ?? "", referenceAnswer: c.referenceAnswer ?? "", isBonus: c.isBonus === true })));
            alert("Rúbrica guardada correctamente.");
        }
        setIsSaving(false);
    }

    // 09-sep-2026: sube/reemplaza el archivo de la pauta Y además dispara la
    // extracción automática de la lista de preguntas + puntaje máximo (ver
    // src/lib/pautaStructure.ts) — esa lista NO cambia cómo se corrige (la
    // IA sigue leyendo la pauta completa en cada corrección, ver grader.ts),
    // solo fija las columnas para el desglose por pregunta y la tabla de
    // resultados. Si la extracción falla, la pauta igual queda subida y
    // sirve para calificar — se muestra una advertencia y el profesor puede
    // definir los criterios a mano abajo.
    async function uploadPauta(file: File) {
        setUploadingRubric(true);
        setPautaWarning(null);
        setPautaNotice(null);
        const res = await uploadPautaFile(file, evaluationId);
        await applyPautaResponse(res);
        setUploadingRubric(false);
    }

    // 11-oct-2026: vuelve a correr el Agente de pauta sobre la pauta ya subida
    // (sin subirla de nuevo), para cuando la lectura falló y no hay preguntas.
    async function rereadPauta() {
        if (!assessment?.rubricFileUrl) return;
        setUploadingRubric(true);
        setPautaWarning(null);
        setPautaNotice(null);
        const res = await fetch(`/api/evaluations/${evaluationId}/rubric/extract`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fileUrl: assessment.rubricFileUrl }),
        });
        await applyPautaResponse(res);
        setUploadingRubric(false);
    }

    async function applyPautaResponse(res: Response) {
        const data = await res.json().catch(() => ({ success: false })) as { success: boolean; rubricFileUrl?: string; evaluation?: Assessment; structureWarning?: string | null; structureNotice?: string | null; error?: string };
        if (!data.success) { setPautaWarning(data.error ?? "Error al leer la pauta."); return; }
        if (data.evaluation) {
            // 27-sep-2026: al leer la pauta, el Agente de pauta también propone
            // la asignatura (y recalcula el puntaje máximo).
            const ev = data.evaluation;
            setAssessment((prev) => prev ? {
                ...prev,
                rubricFileUrl: ev.rubricFileUrl,
                rubricCriteria: ev.rubricCriteria,
                maxTotalScore: ev.maxTotalScore,
                subjectCategory: ev.subjectCategory,
                subjectCategorySource: ev.subjectCategorySource,
                subjectCategoryReason: ev.subjectCategoryReason,
            } : prev);
            setSubjectCategory(ev.subjectCategory ?? "");
            setCriteriaList(ev.rubricCriteria.map((c) => ({ tempId: c.id, name: c.name, maxScore: num(c.maxScore), description: c.description ?? "", referenceAnswer: c.referenceAnswer ?? "", isBonus: c.isBonus === true })));
        } else if (data.rubricFileUrl) {
            setAssessment((prev) => prev ? { ...prev, rubricFileUrl: data.rubricFileUrl! } : prev);
        }
        if (data.structureWarning) setPautaWarning(data.structureWarning);
        if (data.structureNotice) setPautaNotice(data.structureNotice);
    }

    async function saveAIConfig() {
        setIsSavingConfig(true);
        const res = await fetch(`/api/evaluations/${evaluationId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                title: assessment?.title ?? "",
                aiTemperature: useSubjectTemperature ? null : aiTemperature,
                aiPassingPct,
                aiSystemPrompt: aiSystemPrompt.trim() || null,
                aiExtraContext: aiExtraContext.trim() || null,
                aiModel: aiModel || null,
                // Solo si el profesor la cambió: guardarla la deja como "fijada
                // por el profesor" y el Agente de pauta ya no la reemplaza.
                ...(subjectCategory !== (assessment?.subjectCategory ?? "") ? { subjectCategory: subjectCategory || null } : {}),
            }),
        });
        const data = await res.json() as { success: boolean; error?: string; evaluation?: Partial<Assessment> };
        if (!data.success) alert(data.error ?? "Error al guardar configuración.");
        else {
            const ev = data.evaluation;
            setAssessment((prev) => prev && ev ? {
                ...prev,
                aiTemperature: ev.aiTemperature ?? null,
                aiPassingPct: ev.aiPassingPct ?? null,
                aiSystemPrompt: ev.aiSystemPrompt ?? null,
                aiExtraContext: ev.aiExtraContext ?? null,
                aiModel: ev.aiModel ?? null,
                subjectCategory: ev.subjectCategory ?? null,
                subjectCategorySource: ev.subjectCategorySource ?? null,
                subjectCategoryReason: ev.subjectCategoryReason ?? null,
            } : prev);
            alert("Configuración guardada.");
        }
        setIsSavingConfig(false);
    }

    function startRowEdit(sub: Submission) {
        const scores: Record<string, number> = {};
        for (const c of assessment?.rubricCriteria ?? []) {
            const detail = sub.grading?.gradingDetails.find((d) => d.rubricCriteriaId === c.id);
            scores[c.id] = num(detail?.finalScore ?? detail?.aiScore ?? 0);
        }
        setRowScores(scores);
        setRowStatus(sub.grading?.status === "PUBLISHED" ? "PUBLISHED" : "HUMAN_AUDITED");
        setEditingRow(sub.id);
    }

    async function saveRow(sub: Submission) {
        if (!assessment) return;
        setRowSaving(true);
        const scores = assessment.rubricCriteria.map((c) => ({
            rubricCriteriaId: c.id,
            score: Math.min(num(c.maxScore), Math.max(0, rowScores[c.id] ?? 0)),
        }));
        const res = await fetch(`/api/evaluations/${evaluationId}/submissions/${sub.id}/scores`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ scores, status: rowStatus }),
        });
        const data = await res.json() as { success: boolean; error?: string };
        if (!data.success) alert(data.error ?? "Error al guardar puntajes.");
        else { setEditingRow(null); await loadData(); }
        setRowSaving(false);
    }

    // 21-sep-2026: se elimina openEdit() — nunca se llamaba desde ningún
    // botón (era la única función que abría el modal "Editar nota" vía
    // setEditSub, ver comentario del 30-ago-2026 más abajo sobre por qué
    // ese flujo quedó reemplazado por "Ver"/"Auditar"). El modal en sí
    // (editSub/editGrade/etc.) queda igual por ahora — abrirlo requeriría
    // decidir si se recupera ese flujo o se retira del todo, fuera del
    // alcance de esta limpieza de lint.
    async function loadTemplates() {
        const res = await fetch("/api/rubric-templates");
        const data = await res.json() as { templates?: RubricTemplate[] };
        setTemplates(data.templates ?? []);
    }

    async function saveAsTemplate() {
        if (!templateName.trim()) return;
        if (criteriaList.length === 0) { alert("Define al menos un criterio antes de guardar como plantilla."); return; }
        setTemplateSaving(true);
        await fetch("/api/rubric-templates", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                name: templateName.trim(),
                criteria: criteriaList.map((c) => ({
                    name: c.name,
                    description: c.description || undefined,
                    maxScore: Number(c.maxScore),
                    referenceAnswer: c.referenceAnswer || undefined,
                })),
            }),
        });
        setTemplateSaving(false);
        setShowSaveTemplate(false);
        setTemplateName("");
        await loadTemplates();
    }

    function applyTemplate(t: RubricTemplate) {
        if (criteriaList.length > 0 && !confirm(`¿Reemplazar los ${criteriaList.length} criterio(s) actuales con la plantilla "${t.name}"?`)) return;
        setCriteriaList(
            t.criteria.map((c) => ({
                tempId: `tpl-${c.id}`,
                name: c.name,
                maxScore: Number(c.maxScore),
                description: c.description ?? "",
                referenceAnswer: c.referenceAnswer ?? "",
                isBonus: false,
            })),
        );
        setShowLoadTemplate(false);
    }

    async function deleteTemplate(id: string) {
        if (!confirm("¿Eliminar esta plantilla?")) return;
        await fetch(`/api/rubric-templates/${id}`, { method: "DELETE" });
        setTemplates((prev) => prev.filter((t) => t.id !== id));
    }

    async function openHistory(sub: Submission) {
        setHistorySub(sub);
        setHistoryVersions([]);
        setExpandedVersionId(null);
        setHistoryLoading(true);
        try {
            const res = await fetch(`/api/submissions/${sub.id}/versions`);
            const data = await res.json() as { versions?: GradingVersion[] };
            const versions = data.versions ?? [];
            setHistoryVersions(versions);
            if (versions.length > 0) {
                setExpandedVersionId(versions[versions.length - 1].id);
            }
        } finally {
            setHistoryLoading(false);
        }
    }

    async function saveEdit() {
        if (!editSub) return;
        setEditSaving(true);
        const maxTotal = num(assessment?.maxTotalScore ?? 100);
        const passingPct = assessment?.aiPassingPct ?? DEFAULT_PASSING_PCT;
        const hasCriteria = Object.keys(editCriteriaScores).length > 0;

        let finalTotalScore: number;
        let finalGrade: number;

        if (hasCriteria) {
            // Compute from criterion scores
            finalTotalScore = Math.round(Object.values(editCriteriaScores).reduce((a, b) => a + b, 0) * 10) / 10;
            finalGrade = percentageToGrade(maxTotal > 0 ? (finalTotalScore / maxTotal) * 100 : 0, passingPct);
        } else {
            // Compute from direct grade input
            const grade = Math.max(1, Math.min(7, editGrade));
            const pct = grade <= 4
                ? ((grade - 1) / 3) * passingPct
                : passingPct + ((grade - 4) / 3) * (100 - passingPct);
            finalTotalScore = Math.round((pct / 100) * maxTotal * 10) / 10;
            finalGrade = grade;
        }

        const criteriaScores = hasCriteria
            ? Object.entries(editCriteriaScores).map(([gradingDetailId, finalScore]) => ({ gradingDetailId, finalScore }))
            : undefined;

        const res = await fetch(`/api/submissions/${editSub.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                action: editStatus === "PUBLISHED" ? "publish" : "approve",
                finalTotalScore,
                finalGrade,
                finalGeneralFeedback: editFeedback,
                criteriaScores,
            }),
        });
        const data = await res.json() as { success: boolean; error?: string };
        if (!data.success) alert(data.error ?? "Error al guardar.");
        else { setEditSub(null); await loadData(); }
        setEditSaving(false);
    }

    async function gradeOne(submission: Submission) {
        if (!assessment?.rubricFileUrl) { alert("Sube la pauta de corrección antes de calificar con IA (pestaña Rúbrica)."); return; }
        if (assessment.rubricCriteria.length === 0) { alert("La pauta está subida, pero la evaluación no tiene preguntas con puntaje. Vuelve a leer la pauta con IA o define las preguntas en la pestaña Rúbrica antes de calificar."); return; }
        if (!isGradableFile(submission.fileUrl)) { alert("Esta entrega no tiene un archivo calificable (solo JPG/PNG/WEBP/GIF y PDF por ahora). Vuelve a ingresar el examen como foto o PDF."); return; }
        if (submission.grading && submission.grading.status !== "AI_GRADED") {
            const statusTxt = submission.grading.status === "PUBLISHED" ? "publicada" : "revisada";
            if (!confirm(`Esta entrega ya fue ${statusTxt}. ¿Re-calificar con IA de todas formas? La versión anterior quedará guardada en el historial.`)) return;
        }
        setGradingRows((prev) => ({ ...prev, [submission.id]: true }));
        try {
            const res = await fetch(`/api/evaluations/${evaluationId}/grade`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    submissionId: submission.id,
                    passingPercentage: assessment.aiPassingPct ?? DEFAULT_PASSING_PCT,
                }),
            });
            const data = await res.json() as { success: boolean; error?: string };
            if (!data.success) alert(data.error ?? "Error al calificar.");
            else await loadData();
        } finally {
            setGradingRows((prev) => ({ ...prev, [submission.id]: false }));
        }
    }

    function exportExcel() {
        if (!assessment) return;
        exportEvaluationExcel({
            assessmentTitle: assessment.title,
            maxTotalScore: num(assessment.maxTotalScore),
            passingPct: assessment.aiPassingPct ?? DEFAULT_PASSING_PCT,
            criteria: criteria.map((c) => ({ id: c.id, name: c.name, maxScore: num(c.maxScore), isBonus: c.isBonus === true })),
            submissions,
        });
        reportActivity("export.excel", { assessmentId: evaluationId, rows: submissions.length });
    }

    // 26-sep-2026: el cliente llamaba a /grade una vez por entrega, en serie,
    // y la página tenía que quedar abierta. 27-nov-2026: ahora el lote se
    // encola en el servidor (/api/evaluations/[id]/grading-jobs, ver
    // src/lib/gradingJobs.ts), que corrige solo; acá se muestra el progreso.
    async function gradeAll() {
        if (!assessment?.rubricFileUrl) { alert("Sube la pauta de corrección antes de calificar con IA (pestaña Rúbrica)."); return; }
        if (assessment.rubricCriteria.length === 0) { alert("La pauta está subida, pero la evaluación no tiene preguntas con puntaje. Vuelve a leer la pauta con IA o define las preguntas en la pestaña Rúbrica antes de calificar."); return; }
        const pending = submissions.filter((s) => !s.grading || s.grading.status === "PENDING");
        const regradeAll = pending.length === 0;
        const candidates = regradeAll ? submissions : pending;
        const targets = candidates.filter((s) => isGradableFile(s.fileUrl));
        const skipped = candidates.length - targets.length;
        if (targets.length === 0) {
            alert("No hay entregas con un archivo calificable (JPG/PNG/WEBP/GIF o PDF).");
            return;
        }
        // 27-sep-2026: siempre se pide confirmación: califica todo el lote y
        // cada corrección usa créditos de la API del proveedor de IA.
        const aviso = regradeAll
            ? `Todas las entregas ya tienen calificación. ¿Volver a calificar las ${targets.length} con IA?\n\nLas revisiones del profesor quedan guardadas en el historial de versiones.`
            : `¿Calificar con IA ${targets.length} entrega${targets.length === 1 ? "" : "s"} sin corregir?`;
        const omitidas = skipped > 0 ? `\n\nSe omiten ${skipped} sin archivo calificable.` : "";
        // Estimación: entregas × promedio, con dos correcciones en paralelo.
        const perTest = timing?.estimateAvgMs ?? 60_000;
        const fuente = timing?.estimateSource === "evaluacion" ? "en esta evaluación"
            : timing?.estimateSource === "general" ? "en todas las correcciones hasta ahora"
            : "de referencia";
        const estimado = `\n\nTiempo estimado: ${formatDuration(Math.ceil(targets.length / 2) * perTest)} (${formatDuration(perTest)} por prueba ${fuente}; dos a la vez). Se corrige en el servidor: puedes cerrar esta página.`;
        if (!confirm(`${aviso}${omitidas}${estimado}\n\nCada corrección usa créditos de la API de IA.`)) return;

        setJobStarting(true);
        try {
            const res = await fetch(`/api/evaluations/${evaluationId}/grading-jobs`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    submissionIds: targets.map((s) => s.id),
                    passingPercentage: assessment.aiPassingPct ?? DEFAULT_PASSING_PCT,
                }),
            });
            const data = await res.json().catch(() => null) as { success: boolean; error?: string; job?: GradingJobView } | null;
            if (!data?.success || !data.job) {
                alert(data?.error ?? `No se pudo iniciar la corrección (HTTP ${res.status}).`);
                return;
            }
            setJob(data.job);
            setWatchedJobId(data.job.id);
        } finally {
            setJobStarting(false);
        }
    }

    async function stopJob() {
        if (!confirm("¿Detener la corrección? La entrega que se está corrigiendo termina; las que faltan quedan sin corregir.")) return;
        const res = await fetch(`/api/evaluations/${evaluationId}/grading-jobs`, { method: "DELETE" });
        const data = await res.json().catch(() => null) as { success: boolean; error?: string; job?: GradingJobView } | null;
        if (data?.job) setJob(data.job);
        else if (!data?.success) alert(data?.error ?? "No se pudo detener la corrección.");
    }

    async function removeRubricFile() {
        const res = await fetch(`/api/evaluations/${evaluationId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: assessment?.title ?? "", rubricFileUrl: null }),
        });
        const data = await res.json() as { success: boolean };
        if (data.success) setAssessment((prev) => prev ? { ...prev, rubricFileUrl: null } : prev);
    }

    if (loading) {
        return <div className="d-flex justify-content-center align-items-center py-5"><div className="spinner-border text-primary" role="status" /></div>;
    }
    if (!assessment) return <p className="text-secondary">Evaluación no encontrada.</p>;
    if (!assessment.course) return null;

    const criteria = assessment.rubricCriteria;
    const jobRunning = job?.status === "running";
    const gradingAll = jobStarting || jobRunning;
    const isRowBusy = (submissionId: string) => !!gradingRows[submissionId] || (jobRunning && !!job?.running.includes(submissionId));
    const showJob = !!job && (jobRunning || (job.id === watchedJobId && job.id !== dismissedJobId));
    const gradedSubmissions = submissions.filter((s) => s.grading !== null && s.grading.status !== "PENDING");
    const aiGradedCount = submissions.filter((s) => s.grading?.status === "AI_GRADED").length;
    const auditedCount = submissions.filter((s) => s.grading?.status === "HUMAN_AUDITED").length;
    const publishedCount = submissions.filter((s) => s.grading?.status === "PUBLISHED").length;
    // Notas de la IA sin revisar que conviene revisar primero (src/lib/reviewFlags.ts):
    // cerca del 4,0 (28-nov-2026) o con el puntaje máximo (04-dic-2026).
    const priorityOf = (s: (typeof submissions)[number]): PriorityReason | null =>
        s.grading
            ? priorityReviewReason({
                  status: s.grading.status,
                  grade: num(s.grading.finalGrade ?? s.grading.aiGrade),
                  totalScore: num(s.grading.finalTotalScore ?? s.grading.aiTotalScore),
                  maxTotalScore: num(assessment.maxTotalScore),
              })
            : null;
    const priorityNearPass = submissions.filter((s) => priorityOf(s) === "cerca_del_4").length;
    const priorityMax = submissions.filter((s) => priorityOf(s) === "puntaje_maximo").length;
    const priorityParts = [
        priorityNearPass > 0 && `${priorityNearPass === 1 ? "la marcada" : `las ${priorityNearPass} marcadas`} «${PRIORITY_LABELS.cerca_del_4}», donde un error pequeño cambia el aprobado`,
        priorityMax > 0 && `${priorityMax === 1 ? "la marcada" : `las ${priorityMax} marcadas`} «${PRIORITY_LABELS.puntaje_maximo}», donde la IA suele ser más generosa`,
    ].filter((x): x is string => !!x);
    const notas = gradedSubmissions.map((s) => num(s.grading?.aiGrade));
    const totales = gradedSubmissions.map((s) => num(s.grading?.aiTotalScore));
    // 30-ago-2026: corrección holística — "hay rúbrica" ahora significa "hay
    // pauta subida", ya no "hay criterios definidos" (criteria queda solo
    // para mostrar/editar entregas calificadas antes de este cambio).
    const hasRubric = !!assessment.rubricFileUrl;
    // 11-oct-2026: pauta subida pero sin preguntas (el Agente de pauta falló):
    // se avisa en toda la evaluación y no se deja corregir.
    const missingQuestions = hasRubric && criteria.length === 0;
    const colSpanTotal = criteria.length + 4;

    // 27-sep-2026: vista previa de la ruta del Agente Router con lo que está
    // elegido en Config IA (misma regla que src/lib/router.ts: sin asignatura
    // se usa la política "general"; el modelo y la temperatura fijados en la
    // evaluación ganan sobre la tabla).
    const routePolicy = policies.find((p) => p.subject === (subjectCategory || "general"))
        ?? policies.find((p) => p.subject === "general")
        ?? null;
    const routeModel = aiModel || routePolicy?.model || "";
    const routeThinking = routePolicy?.thinking === "adaptive";
    const routeTemperature = useSubjectTemperature ? (routePolicy?.temperature ?? null) : aiTemperature;
    const routeModelInfo = getModel(routeModel);
    const temperatureOmitted = routeThinking || (!!routeModelInfo && !routeModelInfo.supportsTemperature);
    const subjectChanged = subjectCategory !== (assessment.subjectCategory ?? "");

    return (
        <div className="container-fluid px-0">
            <Link
                href={`/cursos/${assessment.courseId}`}
                className="text-decoration-none small text-secondary d-inline-flex align-items-center gap-1 mb-3"
            >
                <ArrowLeft size={14} /> {assessment.course.name}
            </Link>

            <PageHeader
                eyebrow="Evaluación"
                title={assessment.title}
                subtitle={
                    <>
                        {assessment.course.name}
                        {assessment.description && ` — ${assessment.description}`}
                        {" · Puntaje máx: "}
                        <span className="app-num fw-semibold text-dark">{num(assessment.maxTotalScore)}</span>
                    </>
                }
                actions={
                    <>
                        <button
                            type="button"
                            className="btn btn-outline-primary btn-sm d-flex align-items-center gap-2"
                            onClick={() => void gradeAll()}
                            disabled={gradingAll || submissions.length === 0 || missingQuestions}
                            title={!hasRubric ? "Sube la pauta primero" : missingQuestions ? "La evaluación no tiene preguntas con puntaje (pestaña Rúbrica)" : "Calificar todas las entregas pendientes con IA"}
                        >
                            {gradingAll
                                ? <><span className="spinner-border spinner-border-sm" role="status" /> Calificando{job && jobRunning ? ` ${job.counts.done + job.counts.error}/${job.total}` : ""}...</>
                                : <><Brain size={15} /> Calificar todo</>}
                        </button>
                        <Link href={`/evaluaciones/${evaluationId}/ingresar`} className="btn btn-primary btn-sm d-flex align-items-center gap-2">
                            <Upload size={15} /> Ingresar exámenes
                        </Link>
                    </>
                }
            />

            <div className="row g-3 mb-4 row-cols-2 row-cols-xl-5">
                <div className="col">
                    <StatCard label="Entregas" value={submissions.length} icon={<Inbox size={18} />} tone="neutral" />
                </div>
                <div className="col">
                    <StatCard
                        label="Por revisar"
                        value={aiGradedCount}
                        icon={<AlertCircle size={18} />}
                        tone={aiGradedCount > 0 ? "warning" : "neutral"}
                    />
                </div>
                <div className="col">
                    <StatCard label="Revisadas" value={auditedCount} icon={<ClipboardCheck size={18} />} tone="info" />
                </div>
                <div className="col">
                    <StatCard label="Publicadas" value={publishedCount} icon={<Send size={18} />} tone="success" />
                </div>
                <div className="col">
                    <StatCard
                        label="Tiempo por prueba (IA)"
                        value={formatDuration(timing?.avgMs ?? null)}
                        hint={timing && timing.count > 0
                            ? `${formatDuration(timing.totalMs)} en ${timing.count} ${timing.count === 1 ? "corrección" : "correcciones"}`
                            : "Aún sin correcciones"}
                        icon={<Clock size={18} />}
                        tone="neutral"
                    />
                </div>
            </div>

            {showJob && job && (
                <div
                    className={`alert small py-2 px-3 mb-3 ${jobRunning ? "alert-info" : job.status === "done" && job.counts.error === 0 ? "alert-success" : "alert-warning"}`}
                    role="status"
                >
                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                        <span>
                            {jobRunning ? (
                                <>
                                    Corrigiendo con IA en el servidor: <strong>{job.counts.done + job.counts.error} de {job.total}</strong>
                                    {job.counts.error > 0 && ` · ${job.counts.error} con error`}. Puedes cerrar esta página; la corrección sigue.
                                </>
                            ) : job.status === "done" ? (
                                <>Corrección terminada: <strong>{job.counts.done} corregida{job.counts.done === 1 ? "" : "s"}</strong>{job.counts.error > 0 && `, ${job.counts.error} con error`}.</>
                            ) : job.status === "cancelled" ? (
                                <>Corrección detenida: {job.counts.done} corregida{job.counts.done === 1 ? "" : "s"}, {job.counts.cancelled} sin corregir.</>
                            ) : (
                                <>Corrección detenida: {job.stopReason}</>
                            )}
                        </span>
                        {jobRunning ? (
                            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => void stopJob()}>Detener</button>
                        ) : (
                            <button type="button" className="btn-close" aria-label="Cerrar aviso" onClick={() => setDismissedJobId(job.id)} />
                        )}
                    </div>
                    {jobRunning && (
                        <div className="progress mt-2" style={{ height: 6 }} role="progressbar" aria-valuenow={job.counts.done + job.counts.error} aria-valuemin={0} aria-valuemax={job.total}>
                            <div className="progress-bar" style={{ width: `${Math.round(100 * (job.counts.done + job.counts.error) / Math.max(job.total, 1))}%` }} />
                        </div>
                    )}
                    {job.errors.length > 0 && (
                        <ul className="mb-0 mt-2 ps-3">
                            {job.errors.slice(0, 5).map((e) => <li key={e.submissionId}>{e.studentName}: {e.error}</li>)}
                            {job.errors.length > 5 && <li>… y {job.errors.length - 5} más</li>}
                        </ul>
                    )}
                </div>
            )}

            {missingQuestions && (
                <div className="alert alert-danger small py-2 px-3 mb-3" role="alert">
                    <strong>La pauta está subida, pero no se pudieron leer sus preguntas.</strong> Esta evaluación no se puede corregir hasta resolverlo en la pestaña Rúbrica (volver a leer la pauta con IA o definir las preguntas a mano).
                </div>
            )}

            <ul className="nav nav-tabs mb-4">
                <li className="nav-item">
                    <button type="button" className={`nav-link ${tab === "resultados" ? "active" : ""}`} onClick={() => setTab("resultados")}>Resultados</button>
                </li>
                <li className="nav-item">
                    <button type="button" className={`nav-link d-flex align-items-center gap-2 ${tab === "analitica" ? "active" : ""}`} onClick={() => setTab("analitica")}>
                        <BarChart2 size={14} /> Analítica
                    </button>
                </li>
                <li className="nav-item">
                    <button type="button" className={`nav-link d-flex align-items-center gap-2 ${tab === "rubrica" ? "active" : ""}`} onClick={() => setTab("rubrica")}>
                        Rúbrica
                        {missingQuestions ? <span className="badge text-bg-danger">Sin preguntas</span> : hasRubric ? <span className="badge text-bg-success">Definida</span> : <span className="badge text-bg-warning">Sin definir</span>}
                    </button>
                </li>
                <li className="nav-item">
                    <button type="button" className={`nav-link d-flex align-items-center gap-2 ${tab === "config" ? "active" : ""}`} onClick={() => setTab("config")}>
                        <Brain size={14} /> Config IA
                    </button>
                </li>
            </ul>

            {tab === "resultados" && (
                <Card className="border-0">
                    <div className="d-flex justify-content-between align-items-center mb-3">
                        <span className="text-secondary small">{submissions.length} entregas · {gradedSubmissions.length} calificadas</span>
                        <button
                            type="button"
                            className="btn btn-outline-success btn-sm d-flex align-items-center gap-2"
                            onClick={exportExcel}
                            disabled={submissions.length === 0}
                        >
                            <Download size={14} /> Exportar Excel
                        </button>
                    </div>
                    {aiGradedCount > 0 && (
                        <div className="alert alert-warning small py-2 px-3 mb-3" role="note">
                            <strong>{aiGradedCount === 1 ? "1 nota es una propuesta de la IA" : `${aiGradedCount} notas son propuestas de la IA`}</strong>
                            {" "}que nadie ha revisado. Revísalas antes de entregarlas a los alumnos
                            {priorityParts.length > 0 && <>, empezando por {priorityParts.join(" y por ")}</>}.
                            {" "}En el Excel aparecen como «Sin revisar».
                        </div>
                    )}
                    <div className="table-responsive">
                        <table className="table table-hover align-middle mb-0">
                            <thead>
                                <tr>
                                    <th>Estudiante</th>
                                    {criteria.map((c) => (
                                        <th key={c.id} className="text-center text-nowrap">
                                            {c.name}<div className="text-secondary fw-normal small">/{num(c.maxScore)}{c.isBonus ? " bonus" : ""}</div>
                                        </th>
                                    ))}
                                    <th className="text-center">Total</th>
                                    <th className="text-center">Nota</th>
                                    <th className="text-center">Estado</th>
                                    <th className="text-end"><span className="visually-hidden">Acciones</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {submissions.length === 0 && (
                                    <tr><td colSpan={colSpanTotal} className="text-secondary">Sin entregas. Usa &ldquo;Ingresar exámenes&rdquo; para cargar archivos.</td></tr>
                                )}
                                {submissions.map((submission) => {
                                    const isEditing = editingRow === submission.id;
                                    const maxTotal = num(assessment.maxTotalScore);
                                    const passingPct = assessment.aiPassingPct ?? DEFAULT_PASSING_PCT;

                                    // Live-computed values while editing
                                    const liveTotal = isEditing
                                        ? Math.round(criteria.reduce((s, c) => s + (rowScores[c.id] ?? 0), 0) * 10) / 10
                                        : null;
                                    const liveGrade = isEditing && maxTotal > 0
                                        ? percentageToGrade((liveTotal! / maxTotal) * 100, passingPct)
                                        : null;

                                    return (
                                        <tr key={submission.id} className={isEditing ? "table-active" : ""}>
                                            <td>
                                                <Link href={`/entregas/${submission.id}`} className="text-decoration-none fw-medium">
                                                    {submission.student.name}
                                                </Link>
                                            </td>

                                            {/* Criterion cells — editable when row is active */}
                                            {criteria.map((c) => {
                                                if (isEditing) {
                                                    const max = num(c.maxScore);
                                                    return (
                                                        <td key={c.id} className="text-center p-1">
                                                            <input
                                                                type="number"
                                                                min={0} max={max} step={0.5}
                                                                aria-label={c.name}
                                                                className="form-control form-control-sm text-center inline-score-input"
                                                                value={rowScores[c.id] ?? 0}
                                                                onChange={(e) => {
                                                                    const v = Math.min(max, Math.max(0, Number(e.target.value)));
                                                                    setRowScores((prev) => ({ ...prev, [c.id]: v }));
                                                                }}
                                                            />
                                                            <div className="text-secondary inline-score-max">/{max}</div>
                                                        </td>
                                                    );
                                                }
                                                const score = getDetailScore(submission.grading, c.id);
                                                return (
                                                    <td key={c.id} className="text-center">
                                                        {score !== null ? score : <span className="text-secondary">—</span>}
                                                    </td>
                                                );
                                            })}

                                            {/* Total */}
                                            <td className="text-center fw-medium">
                                                {isEditing ? (
                                                    <span className={liveGrade! >= 4 ? "text-success" : "text-danger"}>{liveTotal}</span>
                                                ) : submission.grading && submission.grading.status !== "PENDING" ? (
                                                    num(submission.grading.finalTotalScore ?? submission.grading.aiTotalScore)
                                                ) : <span className="text-secondary">—</span>}
                                            </td>

                                            {/* Nota */}
                                            <td className="text-center">
                                                {isEditing ? (
                                                    <span className={`fw-bold ${liveGrade! >= 4 ? "text-success" : "text-danger"}`}>
                                                        {numFmt(liveGrade!)}
                                                    </span>
                                                ) : (() => {
                                                    const g = submission.grading;
                                                    if (!g || g.status === "PENDING") return <span className="text-secondary">—</span>;
                                                    const hasFinal = g.finalGrade != null;
                                                    const displayGrade = num(hasFinal ? g.finalGrade : g.aiGrade);
                                                    const color = displayGrade >= 4 ? "bg-success-subtle text-success" : "bg-danger-subtle text-danger";
                                                    if (!hasFinal) return <span className={`app-soft-badge ${color}`}><span className="text-warning-emphasis">{numFmt(displayGrade)}</span> <span className="badge bg-warning-subtle text-warning grades-badge">IA</span></span>;
                                                    if (g.status === "PUBLISHED") return <span className={`app-soft-badge ${color} fw-bold`}>{numFmt(displayGrade)}</span>;
                                                    return <span className={`app-soft-badge ${color}`}>{numFmt(displayGrade)} <span className="badge bg-info-subtle text-info grades-badge">A</span></span>;
                                                })()}
                                            </td>

                                            {/* Estado */}
                                            <td className="text-center">
                                                {isEditing ? (
                                                    <select
                                                        className="form-select form-select-sm"
                                                        aria-label="Estado"
                                                        value={rowStatus}
                                                        onChange={(e) => setRowStatus(e.target.value as "HUMAN_AUDITED" | "PUBLISHED")}
                                                    >
                                                        <option value="HUMAN_AUDITED">Revisado</option>
                                                        <option value="PUBLISHED">Publicado</option>
                                                    </select>
                                                ) : submission.grading ? (
                                                    <>
                                                        <span className={`app-soft-badge ${statusClass(submission.grading.status)}`}>
                                                            {statusLabel(submission.grading.status)}
                                                        </span>
                                                        {(() => {
                                                            const reason = priorityOf(submission);
                                                            if (!reason) return null;
                                                            const tone = reason === "cerca_del_4" ? "bg-danger-subtle text-danger" : "bg-warning-subtle text-warning-emphasis";
                                                            return (
                                                                <div>
                                                                    <span className={`badge ${tone} fw-medium mt-1`} title={PRIORITY_HELP[reason]}>
                                                                        {PRIORITY_LABELS[reason]}
                                                                    </span>
                                                                </div>
                                                            );
                                                        })()}
                                                    </>
                                                ) : <span className="text-secondary small">—</span>}
                                            </td>

                                            {/* Acciones */}
                                            <td className="text-end">
                                                {isEditing ? (
                                                    <div className="d-flex gap-1 justify-content-end flex-nowrap">
                                                        <button
                                                            type="button"
                                                            className="btn btn-success btn-sm d-flex align-items-center gap-1"
                                                            disabled={rowSaving}
                                                            onClick={() => void saveRow(submission)}
                                                            aria-label="Guardar puntajes"
                                                        >
                                                            {rowSaving
                                                                ? <span className="spinner-border spinner-border-sm" role="status" />
                                                                : <Check size={13} />}
                                                            Guardar
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-secondary btn-sm"
                                                            onClick={() => setEditingRow(null)}
                                                            aria-label="Cancelar edición"
                                                        >
                                                            <X size={13} />
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <div className="d-flex gap-1 justify-content-end flex-nowrap">
                                                        {isRowBusy(submission.id) ? (
                                                            <button type="button" className="btn btn-outline-primary btn-sm" disabled aria-label="Calificando">
                                                                <span className="spinner-border spinner-border-sm" role="status" />
                                                            </button>
                                                        ) : !submission.grading && isGradableFile(submission.fileUrl) ? (
                                                            <button type="button" className="btn btn-outline-primary btn-sm d-flex align-items-center gap-1" onClick={() => void gradeOne(submission)}>
                                                                <Brain size={13} /> Calificar
                                                            </button>
                                                        ) : submission.grading && isGradableFile(submission.fileUrl) ? (
                                                            <>
                                                                {submission.grading.status === "AI_GRADED" && (
                                                                    <Link href={`/evaluaciones/${evaluationId}/revisar/${submission.id}`} className="btn btn-warning btn-sm">Revisar</Link>
                                                                )}
                                                                <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" onClick={() => setViewSub(submission)} title="Ver prueba y feedback" aria-label="Ver prueba y feedback">
                                                                    <Eye size={13} /> Ver
                                                                </button>
                                                                <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => void gradeOne(submission)} title="Re-calificar con IA" aria-label="Re-calificar con IA">
                                                                    <RefreshCw size={13} />
                                                                </button>
                                                            </>
                                                        ) : submission.grading ? (
                                                            <button type="button" className="btn btn-outline-secondary btn-sm d-flex align-items-center gap-1" onClick={() => setViewSub(submission)}>
                                                                <Eye size={13} /> Ver
                                                            </button>
                                                        ) : (
                                                            <span className="text-secondary small" title="Sin archivo calificable (solo JPG/PNG/WEBP/GIF y PDF por ahora)">Sin archivo</span>
                                                        )}
                                                        {!isRowBusy(submission.id) && (
                                                            <>
                                                                {/* 30-ago-2026: edición inline por criterio es solo
                                                                para entregas calificadas antes de la corrección
                                                                holística — ya no hay criterios que editar acá, se
                                                                usa "Ver"/"Auditar" (edita la nota directo). */}
                                                                {criteria.length > 0 && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-secondary btn-sm"
                                                                        onClick={() => startRowEdit(submission)}
                                                                        title="Editar puntajes por criterio"
                                                                        aria-label="Editar puntajes"
                                                                    >
                                                                        <Pencil size={13} />
                                                                    </button>
                                                                )}
                                                                {submission.grading && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-secondary btn-sm"
                                                                        onClick={() => void openHistory(submission)}
                                                                        title="Ver historial de correcciones IA"
                                                                        aria-label="Historial de versiones"
                                                                    >
                                                                        <History size={13} />
                                                                    </button>
                                                                )}
                                                            </>
                                                        )}
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                            {gradedSubmissions.length > 1 && (
                                <tfoot className="table-light fw-semibold">
                                    {([
                                        { label: "Promedio", fn: (nums: number[]) => numFmt(avg(nums)) },
                                        { label: "Máximo", fn: (nums: number[]) => nums.length > 0 ? String(Math.max(...nums)) : "—" },
                                        { label: "Mínimo", fn: (nums: number[]) => nums.length > 0 ? String(Math.min(...nums)) : "—" },
                                    ] as const).map(({ label, fn }) => (
                                        <tr key={label}>
                                            <td>{label}</td>
                                            {criteria.map((c) => {
                                                const scores = gradedSubmissions.map((s) => getDetailScore(s.grading, c.id)).filter((x): x is number => x !== null);
                                                return <td key={c.id} className="text-center">{fn(scores)}</td>;
                                            })}
                                            <td className="text-center">{fn(totales)}</td>
                                            <td className="text-center">{fn(notas)}</td>
                                            <td /><td />
                                        </tr>
                                    ))}
                                </tfoot>
                            )}
                        </table>
                    </div>
                </Card>
            )}

            {tab === "analitica" && (
                <Card className="border-0">
                    <AnalyticsTab
                        submissions={submissions}
                        criteria={criteria}
                        passingPct={assessment.aiPassingPct ?? DEFAULT_PASSING_PCT}
                    />
                </Card>
            )}

            {tab === "rubrica" && (
                <div className="row g-3">
                    {/* 30-ago-2026: corrección holística — ya no se extraen criterios de la
                    pauta, la IA la lee directo (imagen o PDF) al momento de corregir. */}
                    <div className="col-12">
                        <Card className="border-0">
                            <div className="d-flex justify-content-between align-items-center mb-2">
                                <div>
                                    <h2 className="h6 fw-semibold mb-0">Pauta de corrección</h2>
                                    <p className="text-secondary small mb-0">
                                        Sube la pauta (imagen o PDF, con o sin texto — sirve incluso escaneada) con las preguntas, respuestas esperadas y puntajes.
                                    </p>
                                </div>
                                <input
                                    ref={rubricInputRef}
                                    type="file"
                                    accept={GRADABLE_ACCEPT}
                                    className="d-none"
                                    aria-label="Subir pauta de corrección"
                                    onChange={(e) => { const f = e.target.files?.[0]; if (f) { void uploadPauta(f); e.target.value = ""; } }}
                                />
                                <button
                                    type="button"
                                    className="btn btn-outline-primary btn-sm d-flex align-items-center gap-2 flex-shrink-0"
                                    disabled={uploadingRubric}
                                    onClick={() => rubricInputRef.current?.click()}
                                >
                                    {uploadingRubric ? <span className="spinner-border spinner-border-sm" role="status" /> : <Upload size={14} />}
                                    {assessment?.rubricFileUrl ? "Reemplazar pauta" : "Subir pauta"}
                                </button>
                            </div>
                            {pautaWarning && (
                                <div className="alert alert-warning small py-2 px-3 mb-2" role="alert">
                                    {pautaWarning}
                                </div>
                            )}
                            {pautaNotice && (
                                <div className="alert alert-info small py-2 px-3 mb-2" role="status">
                                    {pautaNotice}
                                </div>
                            )}
                            {missingQuestions && (
                                <div className="alert alert-danger small py-2 px-3 mb-2 d-flex flex-wrap align-items-center justify-content-between gap-2" role="alert">
                                    <span>
                                        <strong>Esta evaluación no tiene preguntas con puntaje.</strong> No se puede corregir hasta que la pauta se lea de nuevo o definas las preguntas a mano más abajo.
                                    </span>
                                    <button type="button" className="btn btn-danger btn-sm flex-shrink-0" disabled={uploadingRubric} onClick={() => void rereadPauta()}>
                                        {uploadingRubric ? "Leyendo…" : "Volver a leer la pauta con IA"}
                                    </button>
                                </div>
                            )}
                            {assessment?.rubricFileUrl ? (() => {
                                const url = assessment.rubricFileUrl!;
                                const filename = url.split("/").pop() ?? url;
                                const isPdf = /\.pdf$/i.test(url);
                                const isImg = /\.(jpe?g|png|webp|gif)$/i.test(url);
                                return (
                                    <div>
                                        {isPdf && <iframe src={url} title="Pauta PDF" className="w-100 rounded-3 mb-2 border-0 submission-file-pdf" />}
                                        {isImg && (
                                            // 21-sep-2026: next/image con `fill` en vez de <img>+eslint-disable
                                            // (ver .submission-file-frame en globals.css).
                                            <div className="submission-file-frame mb-2">
                                                <Image src={url} alt="Pauta de corrección" fill unoptimized sizes="100vw" className="submission-file-img" />
                                            </div>
                                        )}
                                        {!isPdf && !isImg && (
                                            <div className="d-flex align-items-center gap-2 p-3 bg-light rounded-3 mb-2">
                                                <FileText size={24} className="text-secondary flex-shrink-0" />
                                                <span className="text-secondary small flex-grow-1">{filename}</span>
                                            </div>
                                        )}
                                        <div className="d-flex gap-2">
                                            <a href={url} download={filename} className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-2">
                                                <Download size={14} /> Descargar
                                            </a>
                                            <button type="button" className="btn btn-outline-danger btn-sm d-inline-flex align-items-center gap-2" onClick={() => void removeRubricFile()}>
                                                <X size={14} /> Quitar
                                            </button>
                                        </div>
                                    </div>
                                );
                            })() : (
                                <p className="text-secondary small mb-0">Sin pauta subida todavía.</p>
                            )}
                        </Card>
                    </div>

                    {/* 09-sep-2026: la pauta de arriba sigue siendo la única fuente de
                    CÓMO se corrige (la IA la lee completa en cada corrección, ver
                    grader.ts) — esta tabla es la lista de preguntas + puntaje máximo
                    que se le pide de vuelta como desglose, para armar la tabla de
                    resultados por alumno/pregunta. Se propone sola al subir la pauta
                    (ver uploadPauta); el profesor la revisa/edita acá antes de guardar. */}
                    <div className="col-12">
                        <Card className="border-0">
                            <div className="d-flex justify-content-between align-items-center mb-1">
                                <h2 className="h6 fw-semibold mb-0">Preguntas y puntaje máximo</h2>
                                <button type="button" className="btn btn-outline-secondary btn-sm" onClick={addBlankCriterion}>
                                    + Agregar pregunta
                                </button>
                            </div>
                            <p className="text-secondary small mb-2">
                                La IA propone esta lista al subir la pauta, a partir de las preguntas y puntajes que identifica en ella. Revísala y corrígela si algo quedó mal — se usa para pedirle a la IA el desglose de puntaje por pregunta de cada alumno (tabla de &ldquo;Resultados&rdquo; y exportación a Excel), no cambia cómo se corrige la prueba en sí.
                            </p>
                            {criteriaList.length === 0 && (
                                <p className="text-secondary small mb-2">Sin preguntas definidas todavía — sube la pauta arriba, o agrégalas a mano.</p>
                            )}
                            {criteriaList.map((c) => (
                                <div key={c.tempId} className="row g-2 align-items-center mb-2">
                                    <div className="col-4">
                                        <input
                                            type="text"
                                            className="form-control form-control-sm"
                                            placeholder="Código (ej: P1.a.i)"
                                            aria-label="Código de la pregunta"
                                            value={c.name}
                                            onChange={(e) => updateCriterion(c.tempId, { name: e.target.value })}
                                        />
                                    </div>
                                    <div className="col-2">
                                        <input
                                            type="number"
                                            min={0} step={0.5}
                                            className="form-control form-control-sm"
                                            placeholder="Puntaje máx."
                                            aria-label="Puntaje máximo de la pregunta"
                                            value={c.maxScore}
                                            onChange={(e) => updateCriterion(c.tempId, { maxScore: e.target.value === "" ? "" : Number(e.target.value) })}
                                        />
                                    </div>
                                    {/* 26-nov-2026: puntos extra: suman al puntaje del alumno, no al máximo. */}
                                    <div className="col-2">
                                        <div className="form-check mb-0" title="Puntos extra: se suman al puntaje del alumno, pero no al puntaje máximo de la prueba. La nota igual queda topada en 7,0.">
                                            <input
                                                id={`bonus-${c.tempId}`}
                                                type="checkbox"
                                                className="form-check-input"
                                                checked={c.isBonus}
                                                onChange={(e) => updateCriterion(c.tempId, { isBonus: e.target.checked })}
                                            />
                                            <label className="form-check-label small" htmlFor={`bonus-${c.tempId}`}>Bonus</label>
                                        </div>
                                    </div>
                                    <div className="col-3">
                                        <input
                                            type="text"
                                            className="form-control form-control-sm"
                                            placeholder="Descripción breve (opcional)"
                                            aria-label="Descripción de la pregunta"
                                            value={c.description}
                                            onChange={(e) => updateCriterion(c.tempId, { description: e.target.value })}
                                        />
                                    </div>
                                    <div className="col-1 text-end">
                                        <button type="button" className="btn btn-outline-danger btn-sm" aria-label="Quitar pregunta" onClick={() => removeCriterion(c.tempId)}>
                                            <X size={14} />
                                        </button>
                                    </div>
                                </div>
                            ))}
                            {criteriaList.length > 0 && (() => {
                                const base = rubricMaxTotal(criteriaList.map((c) => ({ maxScore: Number(c.maxScore || 0), isBonus: c.isBonus })));
                                const bonus = rubricBonusTotal(criteriaList.map((c) => ({ maxScore: Number(c.maxScore || 0), isBonus: c.isBonus })));
                                return (
                                    <p className="small text-secondary mb-2">
                                        Puntaje máximo de la prueba: <strong className="text-dark">{base} pts</strong>
                                        {bonus > 0 && <> · más {bonus} pts de bonus (la nota igual queda topada en 7,0)</>}
                                    </p>
                                );
                            })()}
                            {criteriaList.length > 0 && (
                                <button type="button" className="btn btn-primary btn-sm d-inline-flex align-items-center gap-2 mt-1" disabled={isSaving} onClick={() => void saveRubric()}>
                                    {isSaving ? <span className="spinner-border spinner-border-sm" role="status" /> : <Save size={14} />}
                                    Guardar preguntas
                                </button>
                            )}
                        </Card>
                    </div>
                </div>
            )}

            {tab === "config" && (
                <div className="row g-3">
                    {/* Model & grading parameters */}
                    <div className="col-12 col-lg-5">
                        <Card hover={false} className="border-0">
                            <h2 className="h5 fw-semibold mb-3 d-flex align-items-center gap-2"><Brain size={18} /> Agente corrector</h2>

                            {/* 27-sep-2026: la asignatura decide la ruta del Agente Router
                                (reemplaza al "Tipo de examen" por palabras clave). */}
                            <div className="mb-3">
                                <label htmlFor="ai-subject" className="form-label small fw-medium">Asignatura</label>
                                <select id="ai-subject" className="form-select" value={subjectCategory} onChange={(e) => setSubjectCategory(e.target.value)}>
                                    <option value="">Sin asignar (se usa la guía General)</option>
                                    {policies.map((p) => (
                                        <option key={p.subject} value={p.subject}>{p.label}</option>
                                    ))}
                                </select>
                                <div className="form-text">
                                    {subjectChanged
                                        ? "Al guardar, la asignatura queda fijada por ti: volver a subir la pauta no la cambia."
                                        : assessment.subjectCategorySource === "profesor"
                                          ? "Fijada por ti. Volver a subir la pauta no la cambia."
                                          : assessment.subjectCategorySource === "ia"
                                            ? `Detectada por la IA al leer la pauta${assessment.subjectCategoryReason ? `: ${assessment.subjectCategoryReason}` : "."}`
                                            : "Se detecta sola al subir la pauta. Decide qué agente corrige: modelo y guía de corrección."}
                                </div>
                            </div>

                            {routePolicy && (
                                <div className="border rounded-3 p-3 mb-3 bg-light small">
                                    <div className="fw-medium mb-2">Ruta del Router para esta evaluación</div>
                                    <ul className="list-unstyled mb-2 d-flex flex-column gap-1">
                                        <li>Guía de corrección: <strong>{routePolicy.label}</strong></li>
                                        <li>
                                            Modelo: <strong>{modelLabel(routeModel)}</strong>{" "}
                                            <span className="text-secondary">{aiModel ? "(fijado en esta evaluación)" : "(según la asignatura)"}</span>
                                        </li>
                                        <li>
                                            Razonamiento: <strong>{thinkingLabel(routePolicy.thinking)}</strong>
                                            {routePolicy.effort && <> · esfuerzo <strong>{effortLabel(routePolicy.effort)}</strong></>}
                                        </li>
                                        <li>
                                            Temperatura:{" "}
                                            {temperatureOmitted
                                                ? <span className="text-secondary">no se envía ({routeThinking
                                                    ? "con razonamiento extendido"
                                                    : routeModelInfo?.provider === "google"
                                                      ? "Google recomienda no cambiarla en Gemini 3"
                                                      : `${modelLabel(routeModel)} no la acepta`})</span>
                                                : <strong>{routeTemperature ?? "la del modelo"}</strong>}
                                        </li>
                                        <li>
                                            Lectura del examen:{" "}
                                            {routePolicy.twoStep
                                                ? <><strong>en dos pasos</strong> <span className="text-secondary">(el Agente de Ingesta transcribe el examen y el modelo corrige sobre la transcripción)</span></>
                                                : <><strong>en un paso</strong> <span className="text-secondary">(el modelo lee el archivo del examen)</span></>}
                                        </li>
                                        {routePolicy.tools && (
                                            <li>
                                                Herramientas de cálculo:{" "}
                                                {routePolicy.twoStep && getModel(routeModel)?.provider === "google"
                                                    ? <><strong>sí</strong> <span className="text-secondary">(compara matrices y verifica productos con fracciones exactas antes de puntuar)</span></>
                                                    : <span className="text-secondary">no se usan ({routePolicy.twoStep ? "solo funcionan con modelos de Gemini" : "solo en dos pasos"})</span>}
                                            </li>
                                        )}
                                    </ul>
                                    <div className="text-secondary">
                                        {routePolicy.source === "benchmark"
                                            ? "Configuración ajustada con el benchmark contra notas de ayudantes."
                                            : "Configuración inicial: se ajustará con el benchmark contra notas de ayudantes."}
                                    </div>
                                    <button
                                        type="button"
                                        className="btn btn-link btn-sm text-decoration-none p-0 mt-2"
                                        onClick={() => setShowGuidance((v) => !v)}
                                    >
                                        {showGuidance ? "Ocultar" : "Ver"} la guía de corrección
                                    </button>
                                    {showGuidance && (
                                        <pre className="mt-2 mb-0 text-secondary" style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: "0.75rem" }}>{routePolicy.guidance}</pre>
                                    )}
                                </div>
                            )}

                            <div className="mb-3">
                                <label htmlFor="ai-model" className="form-label small fw-medium">Modelo</label>
                                <select id="ai-model" className="form-select" value={aiModel} onChange={(e) => setAiModel(e.target.value)}>
                                    <option value="">Según la asignatura{routePolicy ? ` (${modelLabel(routePolicy.model)})` : ""}</option>
                                    {/* 27-sep-2026: agrupados por proveedor (Anthropic, OpenAI, Google). */}
                                    {modelsByProvider().map((group) => (
                                        <optgroup key={group.provider} label={group.label}>
                                            {group.models.map((m) => (
                                                <option key={m.id} value={m.id} disabled={providerKeys[group.provider] === false && m.id !== aiModel}>
                                                    {m.label}{m.generation === "anterior" ? " — generación anterior" : ""} (US${pricingAt(m).input} / US${pricingAt(m).output} por millón de tokens)
                                                    {providerKeys[group.provider] === false ? " — sin clave API" : ""}
                                                </option>
                                            ))}
                                        </optgroup>
                                    ))}
                                    {aiModel && !getModel(aiModel) && <option value={aiModel}>{aiModel} (fuera del catálogo)</option>}
                                </select>
                                <div className="form-text">Con &quot;Según la asignatura&quot; decide la tabla de ruteo. Fijar un modelo aquí sirve para comparar modelos en esta evaluación.</div>
                            </div>

                            <div className="mb-3">
                                <div className="form-check">
                                    <input
                                        id="ai-temp-subject"
                                        type="checkbox"
                                        className="form-check-input"
                                        checked={useSubjectTemperature}
                                        onChange={(e) => {
                                            setUseSubjectTemperature(e.target.checked);
                                            // Al fijarla a mano, parte desde la de la asignatura.
                                            if (!e.target.checked && assessment.aiTemperature == null && routePolicy?.temperature != null) {
                                                setAiTemperature(routePolicy.temperature);
                                            }
                                        }}
                                    />
                                    <label htmlFor="ai-temp-subject" className="form-check-label small fw-medium">
                                        Temperatura según la asignatura{routePolicy?.temperature != null ? ` (${routePolicy.temperature})` : ""}
                                    </label>
                                </div>
                                {!useSubjectTemperature && (
                                    <div className="mt-2">
                                        <label className="form-label small fw-medium d-flex justify-content-between">
                                            Temperatura
                                            <span className="text-primary fw-bold">{aiTemperature.toFixed(2)}</span>
                                        </label>
                                        <input
                                            type="range" className="form-range" min={0} max={1} step={0.05}
                                            aria-label="Temperatura del modelo"
                                            value={aiTemperature}
                                            onChange={(e) => setAiTemperature(Number(e.target.value))}
                                        />
                                        <div className="d-flex justify-content-between text-secondary ai-config-range-labels">
                                            <span>0.0 — Determinista</span>
                                            <span>1.0 — Creativo</span>
                                        </div>
                                    </div>
                                )}
                                <div className="form-text">
                                    Sonnet 5, Opus 5, Opus 4.8 y los GPT no aceptan temperatura, en Gemini 3 Google recomienda no cambiarla, y con razonamiento extendido tampoco se envía: en esos casos se omite y queda anotado en el registro de la ejecución.
                                </div>
                            </div>

                            <div className="mb-0">
                                <label className="form-label small fw-medium">Porcentaje de aprobación (%)</label>
                                <div className="input-group">
                                    <input
                                        type="number" className="form-control" min={1} max={99}
                                        aria-label="Porcentaje de aprobación"
                                        value={aiPassingPct}
                                        onChange={(e) => setAiPassingPct(Number(e.target.value))}
                                    />
                                    <span className="input-group-text">%</span>
                                </div>
                                <div className="form-text">Porcentaje del puntaje con que se obtiene un 4,0 (escala 1–7). Con 50 % la nota es lineal: 1 + 6 × puntaje / máximo.</div>
                            </div>
                        </Card>
                    </div>

                    {/* Prompt customization */}
                    <div className="col-12 col-lg-7">
                        <Card hover={false} className="border-0 mb-3">
                            <h2 className="h5 fw-semibold mb-1">Prompt del sistema</h2>
                            <p className="text-secondary small mb-2">
                                Si se deja vacío, se usa el prompt integrado con la guía de corrección de la asignatura. Si lo completas, reemplaza esa guía: úsalo solo si necesitas un criterio de corrección propio del ramo.
                            </p>
                            <textarea
                                className="form-control font-monospace ai-config-prompt"
                                rows={9}
                                aria-label="Prompt del sistema personalizado"
                                placeholder={`Ejemplo:\nEres un corrector de la Universidad de Buenos Aires para el ramo Cálculo II. El idioma es español rioplatense. Los estudiantes deben demostrar dominio de derivadas e integrales definidas. Penaliza fuertemente los errores conceptuales y permite puntaje parcial cuando el método es correcto.`}
                                value={aiSystemPrompt}
                                onChange={(e) => setAiSystemPrompt(e.target.value)}
                            />
                        </Card>

                        <Card hover={false} className="border-0 mb-3">
                            <h2 className="h5 fw-semibold mb-1">Contexto adicional</h2>
                            <p className="text-secondary small mb-2">
                                Se agrega al final del prompt de evaluación (después de la respuesta del estudiante). Úsalo para instrucciones específicas de esta evaluación.
                            </p>
                            <textarea
                                className="form-control ai-config-extra"
                                rows={4}
                                aria-label="Contexto adicional para el modelo"
                                placeholder="Ejemplo: Esta es la primera prueba parcial. La pregunta 1 admite dos enfoques válidos: por sustitución trigonométrica o por partes. Ambos deben recibir puntaje completo si están correctamente ejecutados."
                                value={aiExtraContext}
                                onChange={(e) => setAiExtraContext(e.target.value)}
                            />
                        </Card>

                        <Button
                            type="button"
                            onClick={() => void saveAIConfig()}
                            isLoading={isSavingConfig}
                            icon={<Save size={16} />}
                        >
                            Guardar configuración IA
                        </Button>
                    </div>
                </div>
            )}

            {/* ── View submission + feedback modal (Feature 1) ─────────────────── */}
            <Modal
                isOpen={viewSub !== null}
                onClose={() => setViewSub(null)}
                title={`${viewSub?.student.name ?? ""} — Prueba y feedback IA`}
                footer={
                    <div className="d-flex gap-2 justify-content-end w-100">
                        {viewSub?.fileUrl && isGradableFile(viewSub.fileUrl) && (
                            <button
                                type="button"
                                className="btn btn-outline-primary d-flex align-items-center gap-2"
                                onClick={() => { const s = viewSub; setViewSub(null); void gradeOne(s); }}
                            >
                                <RefreshCw size={14} /> Re-calificar con IA
                            </button>
                        )}
                        <button type="button" className="btn btn-outline-secondary" onClick={() => setViewSub(null)}>Cerrar</button>
                    </div>
                }
            >
                {viewSub && (() => {
                    const g = viewSub.grading;
                    const fileIsImage = viewSub.fileUrl ? /\.(jpe?g|png|webp|gif)$/i.test(viewSub.fileUrl) : false;
                    const fileIsPdf = viewSub.fileUrl ? /\.pdf$/i.test(viewSub.fileUrl) : false;
                    return (
                        <div className="row g-3">
                            {/* Left: exam transcript / file */}
                            <div className="col-12 col-lg-6">
                                <div className="fw-semibold small mb-2 text-secondary">Respuesta del alumno</div>
                                {viewSub.fileUrl && (
                                    <div className="mb-2">
                                        {fileIsImage && (
                                            <div className="submission-view-frame mb-2">
                                                <Image src={viewSub.fileUrl} alt="Prueba" fill unoptimized sizes="100vw" className="submission-view-img" />
                                            </div>
                                        )}
                                        {fileIsPdf && <iframe src={viewSub.fileUrl} title="Prueba PDF" className="w-100 rounded-3 mb-2 border-0 submission-file-pdf" />}
                                        <a href={viewSub.fileUrl} target="_blank" rel="noreferrer" className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center gap-1">
                                            <Download size={12} /> Ver archivo original
                                        </a>
                                    </div>
                                )}
                                {!viewSub.fileUrl && (
                                    <p className="text-secondary small">Sin archivo disponible.</p>
                                )}
                                {viewSub.fileUrl && !fileIsImage && !fileIsPdf && (
                                    <p className="text-secondary small">
                                        Formato no soportado para calificación directa con IA (solo JPG/PNG/WEBP/GIF y PDF por ahora).
                                    </p>
                                )}
                            </div>

                            {/* Right: AI feedback */}
                            <div className="col-12 col-lg-6">
                                <div className="fw-semibold small mb-2 text-secondary">Feedback IA</div>
                                {!g ? (
                                    <p className="text-secondary small">Sin calificación IA todavía.</p>
                                ) : (
                                    <>
                                        {/* Summary badge */}
                                        <div className={`rounded-3 p-3 mb-3 d-flex gap-3 align-items-center ${num(g.finalGrade ?? g.aiGrade) >= 4 ? "bg-success-subtle" : "bg-danger-subtle"}`}>
                                            <span className={`h3 mb-0 fw-bold ${num(g.finalGrade ?? g.aiGrade) >= 4 ? "text-success" : "text-danger"}`}>
                                                {numFmt(num(g.finalGrade ?? g.aiGrade))}
                                            </span>
                                            <div>
                                                <div className="small fw-medium">
                                                    {num(g.finalTotalScore ?? g.aiTotalScore).toFixed(1)} / {num(assessment?.maxTotalScore ?? 100)} pts
                                                </div>
                                                <div className="small text-secondary">{statusLabel(g.status)}</div>
                                            </div>
                                        </div>

                                        {/* General feedback */}
                                        <div className="bg-light rounded-3 p-3 mb-3 small">
                                            <div className="fw-medium mb-1">Retroalimentación general</div>
                                            {g.finalGeneralFeedback ?? g.aiGeneralFeedback}
                                        </div>

                                        {/* Per-criterion */}
                                        {g.gradingDetails.length > 0 && (
                                            <div className="submission-view-criteria">
                                                {g.gradingDetails.map((d) => {
                                                    const maxScore = num(d.rubricCriteria.maxScore);
                                                    const score = num(d.finalScore ?? d.aiScore);
                                                    const pct = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
                                                    return (
                                                        <div key={d.id} className="mb-2 p-2 border rounded-3">
                                                            <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                                                                <span className="small fw-medium">{d.rubricCriteria.name}</span>
                                                                <span className={`fw-bold small text-nowrap ${pct >= 50 ? "text-success" : "text-danger"}`}>
                                                                    {score}/{maxScore}
                                                                </span>
                                                            </div>
                                                            <div className="progress mb-1 submission-view-progress" aria-hidden="true">
                                                                <div
                                                                    className={`progress-bar ${pct >= 50 ? "bg-success" : "bg-danger"}`}
                                                                    style={{ width: `${pct}%` }}
                                                                />
                                                            </div>
                                                            <p className="small text-secondary mb-0">{effectiveFeedback(d)}</p>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        </div>
                    );
                })()}
            </Modal>

            {/* ── Save rubric as template modal (Feature 2) ─────────────────────── */}
            <Modal
                isOpen={showSaveTemplate}
                onClose={() => setShowSaveTemplate(false)}
                title="Guardar rúbrica como plantilla"
                footer={
                    <div className="d-flex gap-2 justify-content-end w-100">
                        <button type="button" className="btn btn-outline-secondary" onClick={() => setShowSaveTemplate(false)}>Cancelar</button>
                        <button
                            type="button"
                            className="btn btn-primary d-flex align-items-center gap-2"
                            disabled={!templateName.trim() || templateSaving}
                            onClick={() => void saveAsTemplate()}
                        >
                            {templateSaving ? <span className="spinner-border spinner-border-sm" role="status" /> : <Save size={14} />}
                            Guardar
                        </button>
                    </div>
                }
            >
                <div>
                    <label htmlFor="template-name" className="form-label fw-medium">Nombre de la plantilla</label>
                    <input
                        id="template-name"
                        type="text"
                        className="form-control"
                        placeholder="Ej: Rúbrica ensayo argumentativo"
                        value={templateName}
                        onChange={(e) => setTemplateName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") void saveAsTemplate(); }}
                        autoFocus
                    />
                    <div className="form-text">Se guardarán {criteriaList.length} criterio(s) con un total de {criteriaList.reduce((s, c) => s + Number(c.maxScore || 0), 0)} pts.</div>
                </div>
            </Modal>

            {/* ── Load rubric template modal (Feature 2) ────────────────────────── */}
            <Modal
                isOpen={showLoadTemplate}
                onClose={() => setShowLoadTemplate(false)}
                title="Cargar plantilla de rúbrica"
                footer={<button type="button" className="btn btn-outline-secondary" onClick={() => setShowLoadTemplate(false)}>Cerrar</button>}
            >
                {templates.length === 0 ? (
                    <p className="text-secondary text-center py-3 mb-0">No tienes plantillas guardadas. Crea una desde el tab de rúbrica.</p>
                ) : (
                    <div>
                        {templates.map((t) => (
                            <div key={t.id} className="border rounded-3 p-3 mb-2 d-flex justify-content-between align-items-start gap-3">
                                <div className="flex-grow-1">
                                    <div className="fw-semibold">{t.name}</div>
                                    <div className="text-secondary small">
                                        {t.criteria.length} criterios · {t.criteria.reduce((s, c) => s + Number(c.maxScore), 0)} pts
                                        · {new Date(t.createdAt).toLocaleDateString("es-CL")}
                                    </div>
                                    {t.description && <div className="text-secondary small mt-1">{t.description}</div>}
                                </div>
                                <div className="d-flex gap-1 flex-shrink-0">
                                    <button
                                        type="button"
                                        className="btn btn-primary btn-sm"
                                        onClick={() => applyTemplate(t)}
                                    >
                                        Usar
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-outline-danger btn-sm"
                                        onClick={() => void deleteTemplate(t.id)}
                                        aria-label="Eliminar plantilla"
                                    >
                                        <Trash2 size={13} />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </Modal>

            {/* Version history modal */}
            <Modal
                isOpen={historySub !== null}
                onClose={() => setHistorySub(null)}
                title={`Historial IA — ${historySub?.student.name ?? ""}`}
                footer={
                    <button type="button" className="btn btn-outline-secondary" onClick={() => setHistorySub(null)}>
                        Cerrar
                    </button>
                }
            >
                {historyLoading && (
                    <div className="text-center py-4">
                        <span className="spinner-border text-primary" role="status" />
                    </div>
                )}
                {!historyLoading && historyVersions.length === 0 && (
                    <p className="text-secondary text-center py-3 mb-0">Sin versiones guardadas aún. Las próximas correcciones quedarán registradas aquí.</p>
                )}
                {!historyLoading && historyVersions.length > 0 && (
                    <div>
                        <p className="text-secondary small mb-3">
                            {historyVersions.length} versión{historyVersions.length !== 1 ? "es" : ""} · La más reciente es la activa.
                        </p>
                        <div className="accordion" id="history-accordion">
                            {[...historyVersions].reverse().map((v) => {
                                const isOpen = expandedVersionId === v.id;
                                const graderTrace = v.traces.find((t) => t.agentRole === "Grader");
                                const routerTrace = v.traces.find((t) => t.agentRole === "Router");
                                const subjectLabel = v.routingPolicy?.label ?? v.subjectCategory;
                                const fecha = new Date(v.createdAt).toLocaleString("es-CL", {
                                    day: "2-digit", month: "2-digit", year: "2-digit",
                                    hour: "2-digit", minute: "2-digit",
                                });
                                const isLatest = v.versionNumber === historyVersions[historyVersions.length - 1].versionNumber;
                                // 27-nov-2026: aviso si la transcripción es bastante más corta que la de
                                // la versión anterior que tenía una (una re-transcripción que perdió contenido).
                                const prevTranscription = historyVersions
                                    .filter((x) => x.versionNumber < v.versionNumber && x.transcriptionUsed)
                                    .at(-1)?.transcriptionUsed ?? null;
                                const transcriptionShrank = !!v.transcriptionUsed && !!prevTranscription
                                    && v.transcriptionUsed !== prevTranscription
                                    && v.transcriptionUsed.length < prevTranscription.length * 0.8;
                                return (
                                    <div key={v.id} className="accordion-item border rounded-3 mb-2 overflow-hidden">
                                        <h2 className="accordion-header">
                                            <button
                                                type="button"
                                                className={`accordion-button py-2 ${isOpen ? "" : "collapsed"}`}
                                                onClick={() => setExpandedVersionId(isOpen ? null : v.id)}
                                                aria-expanded={isOpen ? "true" : "false"}
                                            >
                                                <div className="d-flex align-items-center gap-2 flex-wrap w-100 me-3">
                                                    <span className="fw-semibold">v{v.versionNumber}</span>
                                                    {isLatest && <span className="badge text-bg-primary">Activa</span>}
                                                    <span className={`app-soft-badge ${modelBadgeClass(v.modelUsed)}`}>{modelLabel(v.modelUsed)}</span>
                                                    <span className="app-soft-badge bg-secondary-subtle text-secondary">{subjectLabel ?? "Router anterior"}</span>
                                                    <span className="text-secondary small">{fecha}</span>
                                                    <span className="ms-auto fw-bold">
                                                        {v.grade != null
                                                            ? <span className={Number(v.grade) >= 4 ? "text-success" : "text-danger"}>{Number(v.grade).toFixed(1)}</span>
                                                            : "—"
                                                        }
                                                        <span className="text-secondary fw-normal small ms-1">· {Number(v.totalScore).toFixed(1)} pts</span>
                                                    </span>
                                                </div>
                                            </button>
                                        </h2>
                                        {isOpen && (
                                            <div className="accordion-body pt-2 pb-3">
                                                {/* Config snapshot */}
                                                <div className="d-flex gap-3 flex-wrap mb-2">
                                                    {subjectLabel && <span className="text-secondary small">Asignatura: <strong>{subjectLabel}</strong></span>}
                                                    <span className="text-secondary small">Modelo: <strong>{modelLabel(v.modelUsed)}</strong></span>
                                                    {v.thinkingMode && <span className="text-secondary small">Razonamiento: <strong>{thinkingLabel(v.thinkingMode)}</strong></span>}
                                                    {v.effort && <span className="text-secondary small">Esfuerzo: <strong>{effortLabel(v.effort)}</strong></span>}
                                                    {v.temperature != null && <span className="text-secondary small">Temp: <strong>{v.temperature}</strong></span>}
                                                    {v.examType && <span className="text-secondary small">Tipo (Router anterior): <strong>{v.examType}</strong></span>}
                                                    <span className="text-secondary small">Corrección: <strong>{v.transcriptionUsed ? "dos pasos" : "un paso"}</strong></span>
                                                    <span className="text-secondary small">Tokens: <strong>{v.promptTokens + v.completionTokens}</strong></span>
                                                    <span className="text-secondary small">Tiempo: <strong>{(v.executionTimeMs / 1000).toFixed(1)}s</strong></span>
                                                </div>
                                                {routerTrace?.chainOfThought && (
                                                    <p className="text-secondary small mb-3">Router: {routerTrace.chainOfThought}</p>
                                                )}
                                                {graderTrace?.notes && (
                                                    <p className="text-secondary small mb-3">Nota: {graderTrace.notes}</p>
                                                )}

                                                {v.auditedStatus && v.auditedGrade != null && (
                                                    <div className="small mb-3">
                                                        <span className="app-soft-badge bg-info-subtle text-info me-2">
                                                            {v.auditedStatus === "PUBLISHED" ? "Publicada por el profesor" : "Revisada por el profesor"}
                                                        </span>
                                                        Nota del profesor: <strong>{Number(v.auditedGrade).toFixed(1)}</strong>
                                                        {v.auditedTotalScore != null && <span className="text-secondary"> · {Number(v.auditedTotalScore).toFixed(1)} pts</span>}
                                                    </div>
                                                )}

                                                {/* Feedback */}
                                                <div className="bg-light rounded-3 p-3 mb-3 small">{v.generalFeedback}</div>

                                                {/* Per-criterion table */}
                                                {v.details.length > 0 && (
                                                    <div className="table-responsive">
                                                        <table className="table table-sm align-middle mb-0">
                                                            <thead className="table-light">
                                                                <tr>
                                                                    <th>Criterio</th>
                                                                    <th className="text-center">Ptje</th>
                                                                    <th className="text-center">Máx</th>
                                                                    <th>Feedback</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody>
                                                                {v.details.map((d) => (
                                                                    <tr key={d.id}>
                                                                        <td className="fw-medium small text-nowrap">{d.rubricCriteria.name}</td>
                                                                        <td className="text-center fw-bold">{Number(d.score).toFixed(1)}</td>
                                                                        <td className="text-center text-secondary small">{Number(d.rubricCriteria.maxScore)}</td>
                                                                        <td className="small text-secondary">{d.feedback}</td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                )}

                                                {v.transcriptionUsed && (
                                                    <details className="mt-2">
                                                        <summary className="text-secondary small version-cot-summary">
                                                            Transcripción usada ({v.transcriptionUsed.length.toLocaleString("es-CL")} caracteres{v.transcriptionEdited ? ", editada por el profesor" : ""})
                                                            {transcriptionShrank && (
                                                                <span className="badge text-bg-warning ms-2">
                                                                    {Math.round(100 * (1 - v.transcriptionUsed.length / (prevTranscription?.length ?? 1)))} % más corta que la versión anterior
                                                                </span>
                                                            )}
                                                        </summary>
                                                        <div className="mt-2 font-monospace p-2 bg-light rounded-3 version-cot">
                                                            <span className="text-secondary" style={{ whiteSpace: "pre-wrap" }}>{v.transcriptionUsed}</span>
                                                        </div>
                                                    </details>
                                                )}

                                                {/* Chain of thought — collapsible (26-sep-2026: desde el registro de ejecuciones) */}
                                                {graderTrace?.chainOfThought && (
                                                    <details className="mt-2">
                                                        <summary className="text-secondary small version-cot-summary">Razonamiento del modelo</summary>
                                                        <div className="mt-2 font-monospace p-2 bg-light rounded-3 version-cot">
                                                            <span className="text-secondary" style={{ whiteSpace: "pre-wrap" }}>{graderTrace.chainOfThought}</span>
                                                        </div>
                                                    </details>
                                                )}
                                                {/* 27-sep-2026: resumen del razonamiento extendido, si la ruta lo usó. */}
                                                {graderTrace?.thinking && (
                                                    <details className="mt-2">
                                                        <summary className="text-secondary small version-cot-summary">Razonamiento extendido (resumen)</summary>
                                                        <div className="mt-2 font-monospace p-2 bg-light rounded-3 version-cot">
                                                            <span className="text-secondary" style={{ whiteSpace: "pre-wrap" }}>{graderTrace.thinking}</span>
                                                        </div>
                                                    </details>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </Modal>

            {/* Quick-edit grade modal */}
            <Modal
                isOpen={editSub !== null}
                onClose={() => setEditSub(null)}
                title={`Editar nota — ${editSub?.student.name ?? ""}`}
                footer={
                    <div className="d-flex gap-2 justify-content-end w-100">
                        <button type="button" className="btn btn-outline-secondary" onClick={() => setEditSub(null)}>
                            Cancelar
                        </button>
                        <button
                            type="button"
                            className="btn btn-success d-flex align-items-center gap-2"
                            disabled={editSaving}
                            onClick={() => void saveEdit()}
                        >
                            {editSaving ? <span className="spinner-border spinner-border-sm" role="status" /> : <Save size={15} />}
                            Guardar
                        </button>
                    </div>
                }
            >
                {editSub && (() => {
                    const maxTotal = num(assessment?.maxTotalScore ?? 100);
                    const passingPct = assessment?.aiPassingPct ?? DEFAULT_PASSING_PCT;
                    const details = editSub.grading?.gradingDetails ?? [];
                    const hasCriteria = details.length > 0;

                    // Live-computed values from criterion inputs
                    const editTotal = hasCriteria
                        ? Math.round(Object.values(editCriteriaScores).reduce((a, b) => a + b, 0) * 10) / 10
                        : null;
                    const computedGrade = hasCriteria && maxTotal > 0
                        ? percentageToGrade((editTotal! / maxTotal) * 100, passingPct)
                        : editGrade;
                    const displayGrade = Math.max(1, Math.min(7, computedGrade));
                    const isApproved = displayGrade >= 4;

                    return (
                        <div className="row g-3">
                            {/* Per-criterion score table */}
                            {hasCriteria && (
                                <div className="col-12">
                                    <div className="fw-medium small mb-2">Puntajes por criterio</div>
                                    <div className="table-responsive">
                                        <table className="table table-sm align-middle mb-0 border rounded-3 overflow-hidden">
                                            <thead className="table-light">
                                                <tr>
                                                    <th>Criterio</th>
                                                    <th className="text-center text-nowrap text-secondary fw-normal">IA propuso</th>
                                                    <th className="text-center edit-score-col">Puntaje final</th>
                                                    <th className="text-center">Máx</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {details.map((d) => {
                                                    const max = num(d.rubricCriteria.maxScore);
                                                    const current = editCriteriaScores[d.id] ?? num(d.aiScore);
                                                    const pct = max > 0 ? Math.round((current / max) * 100) : 0;
                                                    return (
                                                        <tr key={d.id}>
                                                            <td>
                                                                <div className="small fw-medium">{d.rubricCriteria.name}</div>
                                                                {effectiveFeedback(d) && <div className="text-secondary edit-criterion-hint">{effectiveFeedback(d)}</div>}
                                                            </td>
                                                            <td className="text-center text-secondary small">
                                                                {numFmt(num(d.aiScore))}
                                                            </td>
                                                            <td className="text-center">
                                                                <input
                                                                    type="number"
                                                                    min={0} max={max} step={0.5}
                                                                    aria-label={`Puntaje ${d.rubricCriteria.name}`}
                                                                    className="form-control form-control-sm text-center"
                                                                    value={current}
                                                                    onChange={(e) => {
                                                                        const v = Math.min(max, Math.max(0, Number(e.target.value)));
                                                                        setEditCriteriaScores((prev) => ({ ...prev, [d.id]: v }));
                                                                    }}
                                                                />
                                                            </td>
                                                            <td className="text-center">
                                                                <span className="text-secondary small">{max}</span>
                                                                <span className={`d-block grades-badge badge ${pct >= 50 ? "bg-success-subtle text-success" : "bg-warning-subtle text-warning"}`}>
                                                                    {pct}%
                                                                </span>
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            )}

                            {/* Summary row */}
                            <div className="col-12">
                                <div className={`d-flex align-items-center gap-3 p-3 rounded-3 ${isApproved ? "bg-success-subtle" : "bg-danger-subtle"}`}>
                                    {hasCriteria ? (
                                        <>
                                            <div className="text-secondary small">Total:</div>
                                            <span className="fw-bold">{editTotal}/{maxTotal}</span>
                                            <div className="text-secondary small ms-2">→ Nota calculada:</div>
                                        </>
                                    ) : (
                                        <div className="text-secondary small">Nota final:</div>
                                    )}
                                    <span className={`h4 mb-0 fw-bold ${isApproved ? "text-success" : "text-danger"}`}>
                                        {numFmt(displayGrade)}
                                    </span>
                                    <span className={`fw-medium small ${isApproved ? "text-success" : "text-danger"}`}>
                                        {isApproved ? "Aprobado" : "Reprobado"}
                                    </span>
                                    {editSub.grading?.aiGrade != null && (
                                        <span className="text-secondary small ms-auto">
                                            IA: {numFmt(num(editSub.grading.aiGrade))}
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Direct grade input — only when no criteria */}
                            {!hasCriteria && (
                                <div className="col-sm-6">
                                    <label htmlFor="edit-grade" className="form-label fw-medium">Nota final (1.0 – 7.0)</label>
                                    <input
                                        id="edit-grade"
                                        type="number"
                                        className="form-control form-control-lg text-center fw-bold"
                                        min={1} max={7} step={0.1}
                                        value={editGrade}
                                        onChange={(e) => setEditGrade(Number(e.target.value))}
                                    />
                                </div>
                            )}

                            <div className={hasCriteria ? "col-12" : "col-sm-6"}>
                                <label htmlFor="edit-status" className="form-label fw-medium">Estado</label>
                                <select
                                    id="edit-status"
                                    className="form-select"
                                    value={editStatus}
                                    onChange={(e) => setEditStatus(e.target.value as "HUMAN_AUDITED" | "PUBLISHED")}
                                >
                                    <option value="HUMAN_AUDITED">Revisado (no visible al estudiante)</option>
                                    <option value="PUBLISHED">Publicado (visible al estudiante)</option>
                                </select>
                            </div>

                            <div className="col-12">
                                <label htmlFor="edit-feedback" className="form-label fw-medium">Retroalimentación</label>
                                <textarea
                                    id="edit-feedback"
                                    className="form-control"
                                    rows={3}
                                    placeholder="Comentario para el estudiante (opcional)..."
                                    value={editFeedback}
                                    onChange={(e) => setEditFeedback(e.target.value)}
                                />
                            </div>
                        </div>
                    );
                })()}
            </Modal>
        </div>
    );
}
