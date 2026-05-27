import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

type BatchRecordInput = {
    apellido: string;
    nombre: string;
    fileName: string;
    textoExtraido: string;
};

export async function POST(request: NextRequest) {
    const body = await request.json();

    const courseId = (body?.courseId ?? "").toString();
    const evaluationId = (body?.evaluationId ?? "").toString();
    const inputRecords = Array.isArray(body?.records) ? (body.records as BatchRecordInput[]) : [];

    if (!courseId || !evaluationId || inputRecords.length === 0) {
        return NextResponse.json(
            { success: false, error: "courseId, evaluationId y records son requeridos" },
            { status: 400 },
        );
    }

    await prisma.$transaction(
        inputRecords.map((record) =>
            prisma.ocrRecord.upsert({
                where: {
                    evaluationId_fileName: {
                        evaluationId,
                        fileName: record.fileName,
                    },
                },
                update: {
                    courseId,
                    apellido: record.apellido,
                    nombre: record.nombre,
                    textoExtraido: record.textoExtraido,
                    createdAt: new Date(),
                },
                create: {
                    courseId,
                    evaluationId,
                    apellido: record.apellido,
                    nombre: record.nombre,
                    fileName: record.fileName,
                    textoExtraido: record.textoExtraido,
                },
            }),
        ),
    );

    return NextResponse.json({ success: true, saved: inputRecords.length });
}
