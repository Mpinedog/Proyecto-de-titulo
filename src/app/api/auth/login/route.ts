import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { buildSessionCookie, SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS } from "@/lib/session";
import { hashPassword, isHashedPassword, verifyHashedPassword } from "@/lib/password";
import { clearLoginFailures, clientIp, loginBlockedFor, recordLoginFailure } from "@/lib/loginRateLimit";

export async function POST(request: NextRequest) {
    try {
        const { email, password } = await request.json() as { email?: string; password?: string };

        if (!email || !password) {
            return NextResponse.json({ success: false, error: "Email y contraseña requeridos" }, { status: 400 });
        }

        // 11-oct-2026: límite de intentos fallidos por correo y por IP (ver
        // src/lib/loginRateLimit.ts).
        const normalizedEmail = email.toLowerCase().trim();
        const ip = clientIp(request.headers);
        const waitSeconds = await loginBlockedFor(normalizedEmail, ip);
        if (waitSeconds > 0) {
            const minutes = Math.ceil(waitSeconds / 60);
            return NextResponse.json(
                {
                    success: false,
                    error: `Demasiados intentos fallidos. Espera ${minutes} ${minutes === 1 ? "minuto" : "minutos"} e inténtalo de nuevo.`,
                },
                { status: 429, headers: { "Retry-After": String(waitSeconds) } },
            );
        }

        const user = await prisma.user.findUnique({
            where: { email: normalizedEmail },
            select: { id: true, name: true, email: true, role: true, password: true },
        });

        if (!user) {
            await recordLoginFailure(normalizedEmail, ip);
            await logActivity({ userId: null, action: "auth.login_failed", email: normalizedEmail, ip, details: { reason: "sin cuenta" } });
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
            await recordLoginFailure(normalizedEmail, ip);
            await logActivity({ userId: user.id, action: "auth.login_failed", email: normalizedEmail, ip, details: { reason: "contraseña incorrecta" } });
            return NextResponse.json({ success: false, error: "Credenciales inválidas" }, { status: 401 });
        }
        await clearLoginFailures(normalizedEmail);

        // 11-oct-2026: los alumnos no tienen acceso a la app (existen solo como
        // registros de notas). Desde hoy se crean sin contraseña usable; esto
        // cubre las cuentas viejas que tenían "demo1234".
        if (user.role === "STUDENT") {
            return NextResponse.json(
                { success: false, error: "Los alumnos no tienen acceso a la plataforma." },
                { status: 403 },
            );
        }

        if (!isHashedPassword(user.password)) {
            await prisma.user.update({ where: { id: user.id }, data: { password: hashPassword(password) } });
        }

        // 27-nov-2026: registro de actividad. El último acceso queda al día para
        // que la primera página no cuente además una «entrada» aparte.
        await prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } }).catch(() => null);
        await logActivity({ userId: user.id, action: "auth.login", ip });

        const cookieValue = await buildSessionCookie(user.id, user.role, user.name);
        const redirectTo = "/inicio";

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
