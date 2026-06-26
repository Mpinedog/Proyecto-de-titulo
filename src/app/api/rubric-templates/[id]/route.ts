import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function DELETE(
    _req: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const { id } = await context.params;
    const template = await prisma.rubricTemplate.findUnique({ where: { id } });

    if (!template) {
        return NextResponse.json({ error: "Plantilla no encontrada" }, { status: 404 });
    }
    if (template.professorId !== session.id && session.role !== "ADMIN") {
        return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    await prisma.rubricTemplate.delete({ where: { id } });
    return NextResponse.json({ success: true });
}
