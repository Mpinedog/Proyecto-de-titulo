import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildSessionCookie, SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS } from "@/lib/session";
import { hashPassword, isHashedPassword, verifyHashedPassword } from "@/lib/password";

export async function POST(request: NextRequest) {
    try {
        const { email, password } = await request.json() as { email?: string; password?: string };

        if (!email || !password) {
            return NextResponse.json({ success: false, error: "Email y contraseña requeridos" }, { status: 400 });
        }

        const user = await prisma.user.findUnique({
            where: { email: email.toLowerCase().trim() },
            select: { id: true, name: true, email: true, role: true, password: true },
        });

        if (!user) {
            return NextResponse.json({ success: false, error: "Credenciales inválidas" }, { status: 401 });
        }

        // 21-sep-2026: hashing de contraseñas (antes se comparaba en texto
        // plano). Cuentas creadas antes de este cambio siguen con la
        // contraseña vieja en texto plano en la base de datos — se detecta
        // por el formato (ver isHashedPassword) y, si el login es exitoso,
        // se migra a hash en este mismo momento (lazy migration): no hace
        // falta tocar la base de datos a mano ni conocer la contraseña de
        // nadie de antemano, se resuelve sola la primera vez que cada
        // cuenta inicia sesión.
        const passwordOk = isHashedPassword(user.password)
            ? verifyHashedPassword(password, user.password)
            : user.password === password;

        if (!passwordOk) {
            return NextResponse.json({ success: false, error: "Credenciales inválidas" }, { status: 401 });
        }

        if (!isHashedPassword(user.password)) {
            await prisma.user.update({ where: { id: user.id }, data: { password: hashPassword(password) } });
        }

        const cookieValue = await buildSessionCookie(user.id, user.role, user.name);
        const redirectTo = user.role === "STUDENT" ? "/student" : "/dashboard";

        const response = NextResponse.json({
            success: true,
            user: { id: user.id, name: user.name, email: user.email, role: user.role },
            redirectTo,
        });

        response.cookies.set(SESSION_COOKIE_NAME, cookieValue, {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
            path: "/",
            maxAge: SESSION_MAX_AGE_SECONDS,
        });

        return response;
    } catch (e) {
        console.error("[auth/login]", e);
        return NextResponse.json({ success: false, error: "Error del servidor" }, { status: 500 });
    }
}
