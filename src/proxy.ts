import { NextRequest, NextResponse } from "next/server";
import { parseSessionCookie, SESSION_COOKIE_NAME } from "./lib/session";

// 27-sep-2026: el panel del profesor ya no vive bajo /dashboard (grupo de
// rutas src/app/(panel)/, que no aparece en la URL), así que se protege cada
// sección por su prefijo. Si se agrega una sección nueva al panel, sumarla a
// PANEL_PREFIXES y al matcher de abajo.
const PANEL_PREFIXES = ["/inicio", "/cursos", "/evaluaciones", "/entregas", "/configuracion", "/admin"];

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

    if (pathname.startsWith("/student")) {
        if (!session || session.role !== "STUDENT") {
            return NextResponse.redirect(new URL("/login", req.url));
        }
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
        "/admin/:path*",
        "/student/:path*",
    ],
};
