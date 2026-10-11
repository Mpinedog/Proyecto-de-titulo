import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function GET() {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
        return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const users = await prisma.user.findMany({
        orderBy: [{ role: "asc" }, { name: "asc" }],
        select: {
            id: true,
            name: true,
            email: true,
            role: true,
            createdAt: true,
            correctionLimit: true,
            maxTokensPerCorrection: true,
            _count: {
                select: {
                    courses: true,
                    submissions: true,
                },
            },
        },
    });

    return NextResponse.json({ success: true, users });
}

// 11-oct-2026: ya no hay POST: el ADMIN no crea cuentas con contraseña por
// defecto, invita (POST /api/admin/invitations) y la persona crea su cuenta al
// aceptar.
