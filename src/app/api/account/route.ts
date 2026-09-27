import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

// 27-sep-2026: perfil del usuario de la sesión (vista Configuración). El
// correo y el rol no se cambian desde acá: los administra el ADMIN.

export async function GET() {
    const session = await getSession();
    if (!session) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });
    const user = await prisma.user.findUnique({
        where: { id: session.id },
        select: { id: true, name: true, email: true, role: true, createdAt: true },
    });
    return NextResponse.json({ success: true, user });
}

export async function PATCH(request: NextRequest) {
    const session = await getSession();
    if (!session) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });

    const body = await request.json().catch(() => null) as { name?: unknown } | null;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (name.length < 2 || name.length > 100) {
        return NextResponse.json({ success: false, error: "El nombre debe tener entre 2 y 100 caracteres." }, { status: 400 });
    }
    // El nombre de la sesión se lee de la base en cada request (src/lib/auth.ts),
    // así que no hace falta volver a emitir la cookie.
    const user = await prisma.user.update({
        where: { id: session.id },
        data: { name },
        select: { id: true, name: true, email: true, role: true },
    });
    return NextResponse.json({ success: true, user });
}
