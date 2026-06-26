import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function GET() {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const templates = await prisma.rubricTemplate.findMany({
        where: { professorId: session.id },
        orderBy: { createdAt: "desc" },
        include: {
            criteria: { orderBy: { order: "asc" } },
        },
    });

    return NextResponse.json({ templates });
}

export async function POST(request: NextRequest) {
    const session = await getSession();
    if (!session || session.role === "STUDENT") {
        return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    const body = await request.json() as {
        name: string;
        description?: string;
        criteria: Array<{ name: string; description?: string; maxScore: number; referenceAnswer?: string }>;
    };

    if (!body.name?.trim()) {
        return NextResponse.json({ error: "El nombre es requerido" }, { status: 400 });
    }
    if (!body.criteria?.length) {
        return NextResponse.json({ error: "La plantilla debe tener al menos un criterio" }, { status: 400 });
    }

    const template = await prisma.rubricTemplate.create({
        data: {
            professorId: session.id,
            name: body.name.trim(),
            description: body.description?.trim() || null,
            criteria: {
                create: body.criteria.map((c, i) => ({
                    name: c.name,
                    description: c.description?.trim() || null,
                    maxScore: c.maxScore,
                    referenceAnswer: c.referenceAnswer?.trim() || null,
                    order: i,
                })),
            },
        },
        include: { criteria: { orderBy: { order: "asc" } } },
    });

    return NextResponse.json({ template }, { status: 201 });
}
