import { NextRequest, NextResponse } from "next/server";
import { parseSessionCookie, SESSION_COOKIE_NAME } from "./lib/session";

export async function proxy(req: NextRequest) {
    const { pathname } = req.nextUrl;
    const cookie = req.cookies.get(SESSION_COOKIE_NAME);
    const session = cookie?.value ? await parseSessionCookie(cookie.value) : null;

    if (pathname.startsWith("/dashboard")) {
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
    matcher: ["/dashboard/:path*", "/student/:path*"],
};
