import { NextRequest, NextResponse } from "next/server";
import { requireAssessmentAccess, requireCourseAccess, requireStaff } from "@/lib/authz";
import { CLIENT_REPORTED_ACTIONS, isActivityAction, logActivity, requestIp } from "@/lib/activity";

// 27-nov-2026: acciones que ocurren en el navegador y el servidor no ve (hoy,
// exportar las notas a Excel, que se arma en la página). Solo se aceptan las
// de CLIENT_REPORTED_ACTIONS y sobre un curso o evaluación al que se tiene acceso.
export async function POST(request: NextRequest) {
    const staff = await requireStaff();
    if (!staff.ok) return staff.response;

    const body = await request.json().catch(() => null) as {
        action?: unknown;
        courseId?: unknown;
        assessmentId?: unknown;
        rows?: unknown;
    } | null;
    const action = body?.action;
    if (!isActivityAction(action) || !CLIENT_REPORTED_ACTIONS.includes(action)) {
        return NextResponse.json({ success: false, error: "Acción no válida" }, { status: 400 });
    }
    const assessmentId = typeof body?.assessmentId === "string" ? body.assessmentId : null;
    let courseId = typeof body?.courseId === "string" ? body.courseId : null;
    if (assessmentId) {
        const auth = await requireAssessmentAccess(assessmentId);
        if (!auth.ok) return auth.response;
        courseId = auth.assessment.courseId;
    } else if (courseId) {
        const auth = await requireCourseAccess(courseId);
        if (!auth.ok) return auth.response;
    } else {
        return NextResponse.json({ success: false, error: "Falta el curso o la evaluación" }, { status: 400 });
    }

    const rows = typeof body?.rows === "number" && Number.isFinite(body.rows) ? Math.round(body.rows) : null;
    await logActivity({
        userId: staff.session.id,
        action,
        courseId,
        assessmentId,
        ip: requestIp(request.headers),
        details: rows !== null ? { rows } : undefined,
    });
    return NextResponse.json({ success: true });
}
