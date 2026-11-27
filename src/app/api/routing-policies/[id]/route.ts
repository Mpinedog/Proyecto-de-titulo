import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { isAdmin, requireStaff } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { parsePolicyInput } from "@/lib/routingPolicyEdit";
import { ensureModelCatalog } from "@/lib/bedrockCatalog";
import { GENERAL_SUBJECT, isDefaultSubject } from "@/lib/routingPolicies";

// 06-nov-2026: editar o borrar una fila de la tabla de ruteo (solo ADMIN,
// desde Configuración). El cambio rige desde la próxima corrección de todas las
// evaluaciones de esa asignatura; las notas ya calculadas no cambian (cada
// GradingVersion guarda la ruta con la que se corrigió).

type Params = { params: Promise<{ id: string }> };

async function requireAdmin() {
    const auth = await requireStaff();
    if (!auth.ok) return auth;
    if (!isAdmin(auth.session)) {
        return { ok: false as const, response: NextResponse.json({ success: false, error: "Solo un administrador puede cambiar la tabla de ruteo." }, { status: 403 }) };
    }
    return auth;
}

export async function PATCH(request: NextRequest, context: Params) {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const current = await prisma.routingPolicy.findUnique({ where: { id } });
    if (!current) return NextResponse.json({ success: false, error: "Ruta no encontrada." }, { status: 404 });

    // La clave no cambia: la usan las evaluaciones (subjectCategory) y el Agente de pauta.
    await ensureModelCatalog();
    const body = await request.json().catch(() => null);
    const parsed = parsePolicyInput(body && typeof body === "object" ? { ...body, subject: current.subject } : body);
    if ("error" in parsed) return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    // parsed.data.subject es current.subject (forzado arriba): no cambia.
    const policy = await prisma.routingPolicy.update({ where: { id }, data: { ...parsed.data, source: "manual" } });
    await logActivity({ userId: auth.session.id, action: "admin.routing_updated", details: { subject: policy.subject, model: policy.model, twoStep: policy.twoStep, change: "editada" } });
    return NextResponse.json({ success: true, policy, warnings: parsed.warnings });
}

export async function DELETE(_request: NextRequest, context: Params) {
    const auth = await requireAdmin();
    if (!auth.ok) return auth.response;
    const { id } = await context.params;
    const current = await prisma.routingPolicy.findUnique({ where: { id } });
    if (!current) return NextResponse.json({ success: true });
    if (current.subject === GENERAL_SUBJECT || isDefaultSubject(current.subject)) {
        return NextResponse.json({ success: false, error: "Las asignaturas por defecto no se borran (la app las vuelve a crear); puedes editarlas o restablecerlas." }, { status: 400 });
    }
    // Las evaluaciones de esta asignatura quedan sin asignatura (onDelete: SetNull) y usan General.
    const assessments = await prisma.assessment.count({ where: { subjectCategory: current.subject } });
    await prisma.routingPolicy.delete({ where: { id } });
    await logActivity({ userId: auth.session.id, action: "admin.routing_updated", details: { subject: current.subject, change: "borrada" } });
    return NextResponse.json({ success: true, assessments });
}
