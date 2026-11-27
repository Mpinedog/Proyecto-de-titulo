import { NextRequest, NextResponse } from "next/server";
import { logActivity, requestIp } from "@/lib/activity";
import { IMPERSONATION_COOKIE_NAME, SESSION_COOKIE_NAME } from "@/lib/session";
import { getSession } from "@/lib/auth";

export async function POST(request: NextRequest) {
    const session = await getSession().catch(() => null);
    if (session) {
        await logActivity({ userId: session.impersonatedBy?.id ?? session.id, action: "auth.logout", ip: requestIp(request.headers) });
    }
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
