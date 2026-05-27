import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { percentageToGrade } from "@/lib/grading";
import { evaluateWithOpenClaw } from "@/lib/openclaw";

type RubricaItem = {
    criterio: string;
    puntajeMaximo: number;
};

function normalizeRubrica(rubrica: unknown): { items: RubricaItem[]; texto: string } {
    if (Array.isArray(rubrica)) {
        const items = rubrica
            .filter((item) => !!item && typeof item === "object")
            .map((item) => {
                const value = item as Record<string, unknown>;
                return {
                    criterio: String(value.criterio ?? "").trim(),
                    puntajeMaximo: Number(value.puntajeMaximo ?? 0),
                };
            })
            .filter((item) => item.criterio.length > 0 && Number.isFinite(item.puntajeMaximo) && item.puntajeMaximo > 0);

        return {
            items,
            texto: items.map((item) => `- ${item.criterio}: ${item.puntajeMaximo} puntos`).join("\n"),
        };
    }

    if (typeof rubrica === "string") {
        return {
            items: [],
            texto: rubrica.trim(),
        };
    }

    return {
        items: [],
        texto: "",
    };
}

export async function POST(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    try {
        const { id } = await context.params;
        const evaluation = await prisma.evaluation.findUnique({ where: { id } });

        if (!evaluation) {
            return NextResponse.json({ success: false, error: "Evaluacion no encontrada" }, { status: 404 });
        }

        const body = await request.json();
        const prueba = String(body?.prueba ?? "").trim();
        const passingPercentage = Number(body?.passingPercentage ?? 60);
        const rubrica = normalizeRubrica(body?.rubrica);

        if (!prueba || !rubrica.texto) {
            return NextResponse.json(
                { success: false, error: "prueba y rubrica son requeridos" },
                { status: 400 },
            );
        }

        const openClawResult = await evaluateWithOpenClaw({
            prueba,
            rubricaTexto: rubrica.texto,
            rubrica: rubrica.items.length ? rubrica.items : undefined,
        });

        const porcentaje = Math.max(
            0,
            Math.min(100, (openClawResult.puntajeObtenido / openClawResult.puntajeMaximo) * 100),
        );

        const nota = percentageToGrade(porcentaje, passingPercentage);

        return NextResponse.json({
            success: true,
            evaluationId: id,
            puntajeObtenido: openClawResult.puntajeObtenido,
            puntajeMaximo: openClawResult.puntajeMaximo,
            porcentaje,
            nota,
            passingPercentage,
            retroalimentacion: openClawResult.retroalimentacion,
            detalle: openClawResult.detalle ?? [],
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : "Error al evaluar con OpenCLAW";
        return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
}
