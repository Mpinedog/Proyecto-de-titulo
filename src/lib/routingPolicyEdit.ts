import { getModel, supportsToolLoop, type Effort } from "./models";

// 06-nov-2026: validación de las filas de la tabla de ruteo (RoutingPolicy)
// que el ADMIN crea o edita desde Configuración. Puro, para poder testearlo.

export interface PolicyInput {
    subject: string;
    label: string;
    model: string;
    thinking: "off" | "adaptive";
    effort: Effort | null;
    temperature: number | null;
    guidance: string;
    twoStep: boolean;
    tools: boolean;
    notes: string | null;
}

export const SUBJECT_KEY = /^[a-z0-9_]{2,40}$/;
const MAX_GUIDANCE = 20000;

/** Clave de asignatura a partir del nombre: "Física I" → "fisica_i". */
export function subjectKeyFromLabel(label: string): string {
    return label
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 40);
}

/**
 * Valida el cuerpo de un POST/PATCH. Devuelve la fila lista para Prisma o el
 * primer error, en español, para mostrarlo tal cual. `warnings` no bloquea.
 */
export function parsePolicyInput(body: unknown): { data: PolicyInput; warnings: string[] } | { error: string } {
    if (!body || typeof body !== "object") return { error: "Cuerpo inválido." };
    const b = body as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

    const label = str(b.label).slice(0, 80);
    if (!label) return { error: "Ponle un nombre a la asignatura." };
    const subject = str(b.subject) || subjectKeyFromLabel(label);
    if (!SUBJECT_KEY.test(subject)) return { error: "La clave de la asignatura solo puede tener minúsculas, números y guion bajo (2 a 40 caracteres)." };

    const model = getModel(str(b.model));
    if (!model) return { error: "Modelo desconocido." };

    const thinking = b.thinking === "adaptive" ? "adaptive" : "off";
    let effort: Effort | null = null;
    if (b.effort !== null && b.effort !== undefined && b.effort !== "") {
        if (!model.efforts.includes(b.effort as Effort)) return { error: `${model.label} no acepta el esfuerzo "${String(b.effort)}".` };
        effort = b.effort as Effort;
    }

    let temperature: number | null = null;
    if (b.temperature !== null && b.temperature !== undefined && b.temperature !== "") {
        const t = Number(b.temperature);
        if (!Number.isFinite(t) || t < 0 || t > 2) return { error: "La temperatura va de 0 a 2 (o vacía para la del modelo)." };
        temperature = Math.round(t * 100) / 100;
    }

    const guidance = str(b.guidance);
    if (!guidance) return { error: "La guía de corrección no puede quedar vacía: es lo que el Grader recibe sobre cómo corregir la asignatura." };
    if (guidance.length > MAX_GUIDANCE) return { error: "La guía es demasiado larga (máx. 20.000 caracteres)." };

    const twoStep = b.twoStep === true;
    const tools = b.tools === true;
    const notes = str(b.notes).slice(0, 2000) || null;

    const warnings: string[] = [];
    if (temperature !== null && !model.supportsTemperature) warnings.push(`${model.label} no acepta temperatura: se omite al llamarlo.`);
    if (tools && !twoStep) warnings.push("Las herramientas de cálculo solo funcionan en dos pasos: con un paso no se usan.");
    if (tools && !supportsToolLoop(model.id)) warnings.push("Las herramientas de cálculo hoy solo funcionan con modelos Gemini (o de Bedrock que las acepten): con este modelo no se usan.");

    return { data: { subject, label, model: model.id, thinking, effort, temperature, guidance, twoStep, tools, notes }, warnings };
}
