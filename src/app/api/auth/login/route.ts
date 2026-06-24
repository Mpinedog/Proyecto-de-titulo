import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildSessionCookie } from "@/lib/session";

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

        if (!user || user.password !== password) {
            return NextResponse.json({ success: false, error: "Credenciales inválidas" }, { status: 401 });
        }

        const cookieValue = buildSessionCookie(user.id, user.role, user.name);
        const redirectTo = user.role === "STUDENT" ? "/student" : "/dashboard";

        const response = NextResponse.json({
            success: true,
            user: { id: user.id, name: user.name, email: user.email, role: user.role },
            redirectTo,
        });

        response.cookies.set("examai_session", cookieValue, {
            httpOnly: true,
            sameSite: "lax",
            path: "/",
            maxAge: 60 * 60 * 24 * 7,
        });

        return response;
    } catch {
        return NextResponse.json({ success: false, error: "Error del servidor" }, { status: 500 });
    }
}
