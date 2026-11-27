import { NextRequest, NextResponse } from "next/server";
import { IMPERSONATION_COOKIE_NAME, SESSION_COOKIE_NAME } from "@/lib/session";

export async function POST(request: NextRequest) {
    const response = NextResponse.redirect(new URL("/login", request.url));
    response.cookies.set(SESSION_COOKIE_NAME, "", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 0,
    });
    // 26-nov-2026: cerrar sesión también termina la personificación.
    response.cookies.set(IMPERSONATION_COOKIE_NAME, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
    return response;
}
