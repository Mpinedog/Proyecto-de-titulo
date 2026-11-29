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
        costLimitUsd?: number | null;
    };

    const data: { correctionLimit?: number | null; maxTokensPerCorrection?: number | null; costLimitUsd?: number | null } = {};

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

    // 29-nov-2026: tope de gasto en IA en US$ (null = sin tope).
    if ("costLimitUsd" in body) {
        const v = body.costLimitUsd === null ? null : Number(body.costLimitUsd);
        if (v !== null && (!Number.isFinite(v) || v < 0)) return NextResponse.json({ error: "Tope de gasto inválido" }, { status: 400 });
        data.costLimitUsd = v === null ? null : Math.round(v * 100) / 100;
    }

    const user = await prisma.user.update({
        where: { id },
        data,
        select: { id: true, correctionLimit: true, maxTokensPerCorrection: true, costLimitUsd: true },
    });

    await logActivity({ userId: session.id, action: "admin.limits_updated", details: { targetUserId: id, correctionLimit: user.correctionLimit, maxTokensPerCorrection: user.maxTokensPerCorrection, costLimitUsd: user.costLimitUsd } });
    return NextResponse.json({ success: true, user });
}
