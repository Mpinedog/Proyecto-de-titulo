import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
    const evaluationId = request.nextUrl.searchParams.get("evaluationId");

    const records = await prisma.ocrRecord.findMany({
        where: evaluationId ? { evaluationId } : undefined,
        orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({ success: true, records });
}
