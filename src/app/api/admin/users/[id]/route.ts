import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { hashPassword } from "@/lib/password";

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
        name?: string;
        email?: string;
        password?: string;
        role?: string;
        correctionLimit?: number | null;
    };

    const data: Record<string, unknown> = {};
    if (body.name?.trim()) data.name = body.name.trim();
    if (body.email?.trim()) data.email = body.email.toLowerCase().trim();
    // 21-sep-2026: hashear la contraseña acá también — ver src/lib/password.ts.
    if (body.password?.trim()) data.password = hashPassword(body.password.trim());
    if (body.role && ["STUDENT", "PROFESSOR", "ADMIN"].includes(body.role)) data.role = body.role;
    if ("correctionLimit" in body) data.correctionLimit = body.correctionLimit === null ? null : Number(body.correctionLimit);

    if (Object.keys(data).length === 0) {
        return NextResponse.json({ error: "Sin cambios" }, { status: 400 });
    }

    if (data.email) {
        const conflict = await prisma.user.findFirst({ where: { email: data.email as string, NOT: { id } } });
        if (conflict) return NextResponse.json({ error: "Email ya en uso" }, { status: 409 });
    }

    const user = await prisma.user.update({
        where: { id },
        data,
        select: { id: true, name: true, email: true, role: true, createdAt: true, correctionLimit: true },
    });

    return NextResponse.json({ success: true, user });
}

export async function DELETE(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const session = await getSession();
    if (!session || session.role !== "ADMIN") {
        return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    const { id } = await context.params;

    if (id === session.id) {
        return NextResponse.json({ error: "No puedes eliminarte a ti mismo" }, { status: 400 });
    }

    await prisma.user.delete({ where: { id } });
    return NextResponse.json({ success: true });
}
