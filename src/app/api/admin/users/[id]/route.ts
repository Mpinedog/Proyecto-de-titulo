import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { hashPassword, passwordProblem } from "@/lib/password";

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
        maxTokensPerCorrection?: number | null;
    };

    const target = await prisma.user.findUnique({ where: { id }, select: { role: true } });
    if (!target) return NextResponse.json({ error: "Usuario no encontrado" }, { status: 404 });
    const isStudent = target.role === "STUDENT";

    const data: Record<string, unknown> = {};
    if (body.name?.trim()) data.name = body.name.trim();
    if (body.email?.trim()) data.email = body.email.toLowerCase().trim();
    // 21-sep-2026: hashear la contraseña acá también — ver src/lib/password.ts.
    // 11-oct-2026: los alumnos no tienen acceso a la app, así que no se les
    // pone contraseña ni se les cambia el rol (darle acceso a alguien = invitarlo).
    if (body.password?.trim()) {
        if (isStudent) return NextResponse.json({ error: "Los alumnos no tienen acceso a la plataforma." }, { status: 400 });
        const problem = passwordProblem(body.password.trim(), (data.email as string | undefined) ?? undefined);
        if (problem) return NextResponse.json({ error: problem }, { status: 400 });
        data.password = hashPassword(body.password.trim());
    }
    if (body.role && body.role !== target.role) {
        if (isStudent || !["PROFESSOR", "ADMIN"].includes(body.role)) {
            return NextResponse.json({ error: "Solo se puede cambiar entre Profesor y Admin. Para dar acceso a alguien, invítalo." }, { status: 400 });
        }
        if (id === session.id) return NextResponse.json({ error: "No puedes cambiar tu propio rol." }, { status: 400 });
        data.role = body.role;
    }
    if ("correctionLimit" in body) data.correctionLimit = body.correctionLimit === null ? null : Number(body.correctionLimit);
    // 11-oct-2026: el panel ya mandaba este campo, pero no se guardaba.
    if ("maxTokensPerCorrection" in body) {
        data.maxTokensPerCorrection = body.maxTokensPerCorrection === null ? null : Number(body.maxTokensPerCorrection);
    }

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
        select: { id: true, name: true, email: true, role: true, createdAt: true, correctionLimit: true, maxTokensPerCorrection: true },
    });

    await logActivity({ userId: session.id, action: "admin.user_updated", details: { targetUserId: user.id, targetName: user.name, fields: Object.keys(data) } });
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

    const removed = await prisma.user.delete({ where: { id } });
    await logActivity({ userId: session.id, action: "admin.user_deleted", details: { targetUserId: id, targetName: removed.name, targetEmail: removed.email } });
    return NextResponse.json({ success: true });
}
