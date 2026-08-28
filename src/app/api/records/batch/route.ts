import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

type BatchRecordInput = {
    studentId?: string;
    apellido?: string;
    nombre?: string;
    fileName: string;
    textoExtraido: string;
};

async function findOrCreateStudent(nombre: string, apellido: string): Promise<string> {
    const fullName = `${nombre} ${apellido}`.trim();
    const email = `${nombre.toLowerCase().replace(/\s+/g, ".")}.${apellido.toLowerCase().replace(/\s+/g, ".")}@student.local`;

    const existing = await prisma.user.findFirst({
        where: { OR: [{ email }, { name: fullName, role: "STUDENT" }] },
    });

    if (existing) return existing.id;

    const created = await prisma.user.create({
        data: { name: fullName, email, role: "STUDENT" },
    });
    return created.id;
}

export async function POST(request: NextRequest) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const body = await request.json();

        const assessmentId = (body?.assessmentId ?? body?.evaluationId ?? "").toString();
        const inputRecords = Array.isArray(body?.records) ? (body.records as BatchRecordInput[]) : [];

        if (!assessmentId || inputRecords.length === 0) {
            return NextResponse.json(
                { success: false, error: "assessmentId y records son requeridos" },
                { status: 400 },
            );
        }

        const assessment = await prisma.assessment.findUnique({ where: { id: assessmentId } });
        if (!assessment) {
            return NextResponse.json({ success: false, error: "Evaluación no encontrada" }, { status: 404 });
        }

        let saved = 0;
        // Cada resultado lleva el submissionId creado/actualizado — lo necesita
        // el caller (p. ej. "Ingresar Exámenes") para poder disparar la
        // calificación con IA inmediatamente después de guardar la entrega.
        const results: Array<{ studentId: string; submissionId: string }> = [];
        for (const record of inputRecords) {
            let studentId: string;

            if (record.studentId) {
                // Prefer explicit studentId (matched enrolled student)
                const student = await prisma.user.findUnique({ where: { id: record.studentId } });
                if (!student) continue;
                studentId = record.studentId;
            } else {
                // Legacy: derive from name fields
                studentId = await findOrCreateStudent(record.nombre ?? "", record.apellido ?? "");
            }

            const submission = await prisma.submission.upsert({
                where: { assessmentId_studentId: { assessmentId, studentId } },
                update: {
                    fileUrl: record.fileName,
                    ocrTranscript: record.textoExtraido,
                    submittedAt: new Date(),
                },
                create: {
                    assessmentId,
                    studentId,
                    fileUrl: record.fileName,
                    ocrTranscript: record.textoExtraido,
                },
            });
            saved++;
            results.push({ studentId, submissionId: submission.id });
        }

        return NextResponse.json({ success: true, saved, results });
    } catch {
        return NextResponse.json({ success: false, error: "Error al guardar submissions" }, { status: 500 });
    }
}
