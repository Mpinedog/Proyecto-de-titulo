import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function PATCH(
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
        return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const { id } = await context.params;
    const body = await request.json();
    const limit = body.correctionLimit === null ? null : Number(body.correctionLimit);

    if (limit !== null && (isNaN(limit) || limit < 0)) {
        return NextResponse.json({ error: "Límite inválido" }, { status: 400 });
    }

    const user = await prisma.user.update({
        where: { id },
        data: { correctionLimit: limit },
        select: { id: true, correctionLimit: true },
    });

    return NextResponse.json({ success: true, user });
}
