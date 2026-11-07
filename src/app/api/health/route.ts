import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// 07-nov-2026: consulta liviana a la base para que Supabase no se pause.
// El plan Free pausa el proyecto tras 7 días sin actividad (pasó el 31-oct) y
// la app queda caída hasta restaurarlo a mano. Vercel Cron llama esta ruta una
// vez al día (vercel.json) y manda "Authorization: Bearer <CRON_SECRET>".
// Sin CRON_SECRET definido la ruta no responde, para no exponer la base.

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
        return NextResponse.json({ ok: false }, { status: 401 });
    }
    const start = Date.now();
    try {
        await prisma.$queryRaw`SELECT 1`;
        return NextResponse.json({ ok: true, db: "ok", ms: Date.now() - start });
    } catch (e) {
        console.error("[health] la base no respondió", e);
        return NextResponse.json({ ok: false, db: "error" }, { status: 503 });
    }
}
