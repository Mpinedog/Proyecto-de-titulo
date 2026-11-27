import { NextRequest, NextResponse } from "next/server";
import { logActivity, requestIp } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import {
    buildImpersonationCookie,
    IMPERSONATION_COOKIE_NAME,
    IMPERSONATION_MAX_AGE_SECONDS,
} from "@/lib/session";

// 26-nov-2026: personificación (solo ADMIN). El ADMIN ve la app como la ve un
// profesor, en solo lectura: src/proxy.ts rechaza todo POST/PUT/PATCH/DELETE a
// la API mientras dura, salvo esta ruta y el cierre de sesión. Dura una hora.
// POST   { userId } → empieza a ver la app como ese profesor.
// DELETE           → vuelve a la cuenta del ADMIN.

function cookieOptions(maxAge: number) {
    return {
        httpOnly: true,
        sameSite: "lax" as const,
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge,
    };
}

export async function POST(request: NextRequest) {
    const session = await getSession();
    if (!session || session.role !== "ADMIN" || session.impersonatedBy) {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
    }

    const body = await request.json().catch(() => null) as { userId?: unknown } | null;
    const userId = typeof body?.userId === "string" ? body.userId.trim() : "";
    const target = userId
        ? await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, role: true } })
        : null;
    if (!target) return NextResponse.json({ success: false, error: "No se encontró esa cuenta." }, { status: 404 });
    if (target.role !== "PROFESSOR") {
        return NextResponse.json({ success: false, error: "Solo se puede ver la app como un profesor." }, { status: 400 });
    }

    console.info(`[personificación] inicio: admin ${session.id} ve la app como ${target.id}`);
    await logActivity({ userId: session.id, action: "admin.impersonation_started", ip: requestIp(request.headers), details: { targetUserId: target.id, targetName: target.name } });
    const response = NextResponse.json({ success: true, redirectTo: "/inicio" });
    response.cookies.set(
        IMPERSONATION_COOKIE_NAME,
        await buildImpersonationCookie(session.id, target.id),
        cookieOptions(IMPERSONATION_MAX_AGE_SECONDS),
    );
    return response;
}

export async function DELETE() {
    const session = await getSession();
    if (session?.impersonatedBy) {
        console.info(`[personificación] fin: admin ${session.impersonatedBy.id} deja de ver la app como ${session.id}`);
        await logActivity({ userId: session.impersonatedBy.id, action: "admin.impersonation_ended", details: { targetUserId: session.id, targetName: session.name } });
    }
    const response = NextResponse.json({ success: true, redirectTo: "/admin/usuarios" });
    response.cookies.set(IMPERSONATION_COOKIE_NAME, "", cookieOptions(0));
    return response;
}
