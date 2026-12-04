import { NextRequest, NextResponse } from "next/server";
import {
    IMPERSONATION_COOKIE_NAME,
    isReadOnlyMethod,
    parseImpersonationCookie,
    parseSessionCookie,
    SESSION_COOKIE_NAME,
} from "./lib/session";

// 27-sep-2026: el panel del profesor ya no vive bajo /dashboard (grupo de
// rutas src/app/(panel)/, que no aparece en la URL), así que se protege cada
// sección por su prefijo. Si se agrega una sección nueva al panel, sumarla a
// PANEL_PREFIXES y al matcher de abajo.
const PANEL_PREFIXES = ["/inicio", "/cursos", "/evaluaciones", "/entregas", "/configuracion", "/uso", "/admin"];

// 26-nov-2026: rutas de la API que se pueden llamar con un método que cambia
// algo mientras el ADMIN personifica: terminar la personificación y salir.
const IMPERSONATION_WRITE_ALLOWED = ["/api/admin/impersonation", "/api/auth/logout"];

function isPanelPath(pathname: string): boolean {
    return PANEL_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export async function proxy(req: NextRequest) {
    const { pathname } = req.nextUrl;
    const cookie = req.cookies.get(SESSION_COOKIE_NAME);
    const session = cookie?.value ? await parseSessionCookie(cookie.value) : null;

    if (isPanelPath(pathname)) {
        if (!session || (session.role !== "PROFESSOR" && session.role !== "ADMIN")) {
            return NextResponse.redirect(new URL("/login", req.url));
        }
    }

    // 26-nov-2026: personificación en solo lectura. Mientras el ADMIN ve la app
    // como un profesor, la API rechaza todo lo que cambie datos y la sección de
    // administración lleva al inicio (el profesor no la tiene).
    const impersonationValue = req.cookies.get(IMPERSONATION_COOKIE_NAME)?.value;
    if (session?.role === "ADMIN" && impersonationValue) {
        const impersonation = await parseImpersonationCookie(impersonationValue);
        if (impersonation && impersonation.adminId === session.id) {
            if (pathname.startsWith("/api/") && !isReadOnlyMethod(req.method) && !IMPERSONATION_WRITE_ALLOWED.includes(pathname)) {
                return NextResponse.json(
                    { success: false, error: "Estás viendo la app como un profesor, en solo lectura: no se pueden hacer cambios. Vuelve a tu cuenta para editar." },
                    { status: 403 },
                );
            }
            if (pathname === "/admin" || pathname.startsWith("/admin/")) {
                return NextResponse.redirect(new URL("/inicio", req.url));
            }
        }
    }

    // 11-oct-2026: el portal del alumno queda cerrado — los alumnos no tienen
    // acceso a la app (solo entran admin y profesores, por invitación). El
    // código de src/app/student/ se conserva por si se reabre más adelante.
    if (pathname.startsWith("/student")) {
        return NextResponse.redirect(new URL("/login", req.url));
    }

    return NextResponse.next();
}

export const config = {
    matcher: [
        "/inicio/:path*",
        "/cursos/:path*",
        "/evaluaciones/:path*",
        "/entregas/:path*",
        "/configuracion/:path*",
        "/uso/:path*",
        "/admin/:path*",
        "/student/:path*",
        "/api/:path*",
    ],
};
