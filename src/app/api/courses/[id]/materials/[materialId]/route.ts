import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function DELETE(
    _request: NextRequest,
    context: { params: Promise<{ id: string; materialId: string }> },
) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    try {
        const { materialId } = await context.params;

        const material = await prisma.courseMaterial.findUnique({ where: { id: materialId }, select: { id: true } });
        if (!material) {
            return NextResponse.json({ success: false, error: "Material no encontrado" }, { status: 404 });
        }

        await prisma.courseMaterial.delete({ where: { id: materialId } });
        return NextResponse.json({ success: true });
    } catch (e) {
        console.error(e);
        return NextResponse.json({ success: false, error: "Error al eliminar material" }, { status: 500 });
    }
}
