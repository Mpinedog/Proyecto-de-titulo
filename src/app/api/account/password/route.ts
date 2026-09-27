import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { hashPassword, isHashedPassword, verifyHashedPassword } from "@/lib/password";

// 27-sep-2026: cambio de contraseña del usuario de la sesión (vista
// Configuración). Exige la contraseña actual, así una sesión abierta en un
// computador ajeno no basta para quitarle la cuenta a nadie. Primer paso
// contra la deuda de la contraseña por defecto "demo1234" (TODO P3).

const MIN_LENGTH = 8;
const WEAK = new Set(["demo1234", "12345678", "password", "contraseña"]);

export async function POST(request: NextRequest) {
    const session = await getSession();
    if (!session) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });

    const body = await request.json().catch(() => null) as { currentPassword?: unknown; newPassword?: unknown } | null;
    const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

    const user = await prisma.user.findUnique({ where: { id: session.id }, select: { id: true, password: true } });
    if (!user) return NextResponse.json({ success: false, error: "Usuario no encontrado" }, { status: 404 });

    // Mismo criterio que el login: hash scrypt, o texto plano heredado.
    const currentOk = isHashedPassword(user.password)
        ? verifyHashedPassword(currentPassword, user.password)
        : user.password === currentPassword;
    if (!currentOk) {
        return NextResponse.json({ success: false, error: "La contraseña actual no es correcta." }, { status: 400 });
    }
    if (newPassword.length < MIN_LENGTH) {
        return NextResponse.json({ success: false, error: `La nueva contraseña debe tener al menos ${MIN_LENGTH} caracteres.` }, { status: 400 });
    }
    if (WEAK.has(newPassword.toLowerCase())) {
        return NextResponse.json({ success: false, error: "Esa contraseña es demasiado común; elige otra." }, { status: 400 });
    }
    if (newPassword === currentPassword) {
        return NextResponse.json({ success: false, error: "La nueva contraseña debe ser distinta de la actual." }, { status: 400 });
    }

    await prisma.user.update({ where: { id: user.id }, data: { password: hashPassword(newPassword) } });
    return NextResponse.json({ success: true });
}
