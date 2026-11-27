import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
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
    const body = await request.json() as {
        correctionLimit?: number | null;
        maxTokensPerCorrection?: number | null;
    };

    const data: { correctionLimit?: number | null; maxTokensPerCorrection?: number | null } = {};

    if ("correctionLimit" in body) {
        const v = body.correctionLimit === null ? null : Number(body.correctionLimit);
        if (v !== null && (isNaN(v) || v < 0)) return NextResponse.json({ error: "Límite inválido" }, { status: 400 });
        data.correctionLimit = v;
    }

    if ("maxTokensPerCorrection" in body) {
        const v = body.maxTokensPerCorrection === null ? null : Number(body.maxTokensPerCorrection);
        if (v !== null && (isNaN(v) || v < 256)) return NextResponse.json({ error: "El mínimo de tokens es 256" }, { status: 400 });
        data.maxTokensPerCorrection = v;
    }

    const user = await prisma.user.update({
        where: { id },
        data,
        select: { id: true, correctionLimit: true, maxTokensPerCorrection: true },
    });

    await logActivity({ userId: session.id, action: "admin.limits_updated", details: { targetUserId: id, correctionLimit: user.correctionLimit, maxTokensPerCorrection: user.maxTokensPerCorrection } });
    return NextResponse.json({ success: true, user });
}
