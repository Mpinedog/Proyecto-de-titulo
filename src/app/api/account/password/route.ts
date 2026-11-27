import { NextRequest, NextResponse } from "next/server";
import { logActivity, requestIp } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { hashPassword, isHashedPassword, passwordProblem, verifyHashedPassword } from "@/lib/password";

// 27-sep-2026: cambio de contraseña del usuario de la sesión (vista
// Configuración). Exige la contraseña actual, así una sesión abierta en un
// computador ajeno no basta para quitarle la cuenta a nadie. Primer paso
// contra la deuda de la contraseña por defecto "demo1234" (TODO P3).
// 11-oct-2026: la política de contraseñas vive en src/lib/password.ts
// (passwordProblem), compartida con la aceptación de invitaciones.

export async function POST(request: NextRequest) {
    const session = await getSession();
    if (!session) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });

    const body = await request.json().catch(() => null) as { currentPassword?: unknown; newPassword?: unknown } | null;
    const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

    const user = await prisma.user.findUnique({ where: { id: session.id }, select: { id: true, password: true, email: true } });
    if (!user) return NextResponse.json({ success: false, error: "Usuario no encontrado" }, { status: 404 });

    // Mismo criterio que el login: hash scrypt, o texto plano heredado.
    const currentOk = isHashedPassword(user.password)
        ? verifyHashedPassword(currentPassword, user.password)
        : user.password === currentPassword;
    if (!currentOk) {
        return NextResponse.json({ success: false, error: "La contraseña actual no es correcta." }, { status: 400 });
    }
    const problem = passwordProblem(newPassword, user.email);
    if (problem) {
        return NextResponse.json({ success: false, error: problem }, { status: 400 });
    }
    if (newPassword === currentPassword) {
        return NextResponse.json({ success: false, error: "La nueva contraseña debe ser distinta de la actual." }, { status: 400 });
    }

    await prisma.user.update({ where: { id: user.id }, data: { password: hashPassword(newPassword) } });
    await logActivity({ userId: user.id, action: "auth.password_changed", ip: requestIp(request.headers) });
    return NextResponse.json({ success: true });
}
