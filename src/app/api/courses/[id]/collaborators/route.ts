import { NextRequest, NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { prisma } from "@/lib/prisma";
import { requireCourseAccess, requireCourseManage } from "@/lib/authz";
import { addCourseToPendingInvitation, courseStaff, findStaffUser } from "@/lib/courseStaff";

// 25-nov-2026: profesores con acceso a un curso (CourseCollaborator), además
// del profesor a cargo. Ver la lista: cualquiera con acceso al curso. Dar o
// quitar acceso: el ADMIN o el profesor a cargo (requireCourseManage).

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: Ctx) {
    const { id } = await context.params;
    const auth = await requireCourseAccess(id);
    if (!auth.ok) return auth.response;

    const staff = await courseStaff(id);
    if (!staff) return NextResponse.json({ success: false, error: "Curso no encontrado" }, { status: 404 });
    return NextResponse.json({ success: true, ...staff, access: auth.access });
}

/** Cuerpo: { email } o { userId } de una cuenta de profesor o ADMIN. */
export async function POST(request: NextRequest, context: Ctx) {
    const { id } = await context.params;
    const auth = await requireCourseManage(id);
    if (!auth.ok) return auth.response;

    try {
        const body = await request.json().catch(() => null);
        const target = await findStaffUser({ userId: body?.userId, email: body?.email });
        if ("error" in target) {
            // Sin cuenta todavía, pero invitado: el acceso queda guardado en la
            // invitación y se aplica cuando la acepte.
            if (!body?.userId && (await addCourseToPendingInvitation(body?.email, id))) {
                await logActivity({ userId: auth.session.id, action: "course.access_granted", courseId: id, details: { email: String(body?.email ?? ""), pendingInvitation: true } });
                return NextResponse.json({ success: true, pendingInvitation: true, ...(await courseStaff(id)) });
            }
            return NextResponse.json({ success: false, error: target.error }, { status: 400 });
        }
        if (target.id === auth.course.professorId) {
            return NextResponse.json({ success: false, error: `${target.name} ya está a cargo de este curso.` }, { status: 400 });
        }

        await prisma.courseCollaborator.upsert({
            where: { courseId_userId: { courseId: id, userId: target.id } },
            update: {},
            create: { courseId: id, userId: target.id },
        });
        await logActivity({ userId: auth.session.id, action: "course.access_granted", courseId: id, details: { targetUserId: target.id, targetName: target.name } });
        return NextResponse.json({ success: true, ...(await courseStaff(id)) });
    } catch {
        return NextResponse.json({ success: false, error: "No se pudo dar acceso al curso" }, { status: 500 });
    }
}

/** Quita el acceso: DELETE ?userId=... o, a un invitado sin cuenta, ?invitationId=... */
export async function DELETE(request: NextRequest, context: Ctx) {
    const { id } = await context.params;
    const auth = await requireCourseManage(id);
    if (!auth.ok) return auth.response;

    const userId = request.nextUrl.searchParams.get("userId")?.trim();
    const invitationId = request.nextUrl.searchParams.get("invitationId")?.trim();
    if (!userId && !invitationId) return NextResponse.json({ success: false, error: "Falta el profesor" }, { status: 400 });

    try {
        if (invitationId) {
            const invitation = await prisma.invitation.findUnique({ where: { id: invitationId }, select: { courseIds: true } });
            if (invitation) {
                await prisma.invitation.update({
                    where: { id: invitationId },
                    data: { courseIds: invitation.courseIds.filter((c) => c !== id) },
                });
            }
        } else {
            await prisma.courseCollaborator.deleteMany({ where: { courseId: id, userId } });
        }
        await logActivity({
            userId: auth.session.id,
            action: "course.access_removed",
            courseId: id,
            details: userId ? { targetUserId: userId } : { invitationId: invitationId ?? null },
        });
        return NextResponse.json({ success: true, ...(await courseStaff(id)) });
    } catch {
        return NextResponse.json({ success: false, error: "No se pudo quitar el acceso" }, { status: 500 });
    }
}
