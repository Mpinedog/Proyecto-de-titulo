import type { RoutingPolicy } from "@prisma/client";
import { modelLabel, supportsToolLoop, type Effort, type ThinkingMode } from "./models";
import { GENERAL_SUBJECT } from "./routingPolicies";

// Agente Router. 27-sep-2026: enruta por ASIGNATURA hacia el agente corrector
// que le corresponde según la tabla de ruteo (RoutingPolicy): modelo,
// razonamiento extendido, esfuerzo, temperatura y guía de corrección. Es el
// "multimodelo" del proyecto: cada asignatura usa el modelo que mejor rinde en
// ella según el benchmark contra notas de ayudantes (OE7).
//
// Reemplaza la versión anterior, que clasificaba el examen por keywords en
// matemática/humanidades/general y solo cambiaba el prompt y la temperatura
// (el modelo era siempre el mismo). La asignatura ya no se adivina por
// palabras: la propone el Agente de pauta al leer la pauta y el profesor la
// puede fijar.
//
// El Router enruta por evaluación, no por pregunta: la corrección es una sola
// llamada con la pauta y el examen completos (decisión de alcance, ver la
// bitácora de decisiones D11).

export interface RoutingInput {
    subjectCategory: string | null;
    subjectCategorySource: string | null;
    // Fijados por el profesor en la evaluación (Config IA); ganan sobre la tabla.
    modelOverride: string | null;
    temperatureOverride: number | null;
}

export interface RoutingDecision {
    subject: string;
    subjectLabel: string;
    policyId: string;
    policySource: string;
    model: string;
    thinking: ThinkingMode;
    effort: Effort | null;
    temperature: number | null;
    guidance: string;
    // 18-oct-2026: corrección en dos pasos (Agente de Ingesta + Grader).
    twoStep: boolean;
    // 18-oct-2026: el Grader puede llamar herramientas de cálculo exacto. Solo en
    // dos pasos (necesitan los números como texto) y con modelos de Gemini.
    tools: boolean;
    reasoning: string;
}

const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

export function routeAssessment(input: RoutingInput, policies: RoutingPolicy[]): RoutingDecision {
    const bySubject = new Map(policies.map((p) => [p.subject, p]));
    const assigned = input.subjectCategory ? bySubject.get(input.subjectCategory) : undefined;
    const policy = assigned ?? bySubject.get(GENERAL_SUBJECT) ?? policies[0];
    if (!policy) throw new Error("La tabla de ruteo está vacía.");

    const reasons: string[] = [];
    if (assigned) {
        reasons.push(
            `Asignatura "${policy.label}", ${input.subjectCategorySource === "profesor" ? "fijada por el profesor" : "detectada por el Agente de pauta"}.`,
        );
    } else if (input.subjectCategory) {
        reasons.push(`La asignatura "${input.subjectCategory}" no está en la tabla de ruteo; se usa la política "${policy.label}".`);
    } else {
        reasons.push(`La evaluación no tiene asignatura asignada (se detecta al subir la pauta o la fija el profesor); se usa la política "${policy.label}".`);
    }

    const modelOverride = input.modelOverride?.trim() || null;
    const model = modelOverride ?? policy.model;
    reasons.push(
        modelOverride
            ? `Modelo ${modelLabel(model)} fijado por el profesor en la evaluación.`
            : `Modelo ${modelLabel(model)} según la tabla de ruteo (origen de la política: ${policy.source}).`,
    );

    const thinking: ThinkingMode = policy.thinking === "adaptive" ? "adaptive" : "off";
    const effort = EFFORTS.includes(policy.effort as Effort) ? (policy.effort as Effort) : null;
    reasons.push(`Razonamiento extendido: ${thinking === "adaptive" ? "sí" : "no"}${effort ? `; esfuerzo ${effort}` : ""}.`);

    const temperature = input.temperatureOverride ?? policy.temperature;
    if (input.temperatureOverride != null) reasons.push(`Temperatura ${temperature} fijada por el profesor.`);

    const twoStep = policy.twoStep;
    reasons.push(
        twoStep
            ? "Corrección en dos pasos: el Agente de Ingesta transcribe el examen y el Grader corrige sobre la transcripción."
            : "Corrección en un paso: el Grader lee el archivo del examen.",
    );

    let tools = false;
    if (policy.tools) {
        if (!twoStep) {
            reasons.push("Las herramientas de cálculo solo se usan en dos pasos: esta corrección va sin ellas.");
        } else if (!supportsToolLoop(model)) {
            reasons.push(`Las herramientas de cálculo solo funcionan con modelos de Gemini (o de Bedrock que las acepten): con ${modelLabel(model)} la corrección va sin ellas.`);
        } else {
            tools = true;
            reasons.push("El Grader puede usar herramientas de cálculo exacto (comparar matrices, verificar productos, aplicar operaciones entre filas).");
        }
    }

    return {
        subject: policy.subject,
        subjectLabel: policy.label,
        policyId: policy.id,
        policySource: policy.source,
        model,
        thinking,
        effort,
        temperature,
        guidance: policy.guidance,
        twoStep,
        tools,
        reasoning: reasons.join(" "),
    };
}
