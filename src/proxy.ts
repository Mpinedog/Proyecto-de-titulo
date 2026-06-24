import { NextRequest, NextResponse } from "next/server";
import { parseSessionCookie } from "./lib/session";

export function proxy(req: NextRequest) {
    const { pathname } = req.nextUrl;
    const cookie = req.cookies.get("examai_session");
    const session = cookie?.value ? parseSessionCookie(cookie.value) : null;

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
