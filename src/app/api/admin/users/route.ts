import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { hashPassword } from "@/lib/password";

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

export async function POST(request: NextRequest) {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
        return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const body = await request.json() as {
        name?: string;
        email?: string;
        password?: string;
        role?: string;
    };

    const name = body.name?.trim();
    const email = body.email?.toLowerCase().trim();
    const password = body.password?.trim() || "demo1234";
    const role = body.role;

    if (!name || !email || !role) {
        return NextResponse.json({ error: "Nombre, email y rol son requeridos" }, { status: 400 });
    }

    if (!["STUDENT", "PROFESSOR", "ADMIN"].includes(role)) {
        return NextResponse.json({ error: "Rol inválido" }, { status: 400 });
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
        return NextResponse.json({ error: "Ya existe un usuario con ese email" }, { status: 409 });
    }

    // 21-sep-2026: la contraseña ya no se guarda en texto plano — ver
    // src/lib/password.ts.
    const user = await prisma.user.create({
        data: { name, email, password: hashPassword(password), role: role as "STUDENT" | "PROFESSOR" | "ADMIN" },
        select: { id: true, name: true, email: true, role: true, createdAt: true, correctionLimit: true },
    });

    return NextResponse.json({ success: true, user }, { status: 201 });
}
