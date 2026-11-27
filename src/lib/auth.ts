import { cookies } from "next/headers";
import { prisma } from "./prisma";
import {
    IMPERSONATION_COOKIE_NAME,
    parseImpersonationCookie,
    parseSessionCookie,
    SESSION_COOKIE_NAME,
} from "./session";
import { isDevStage } from "./stage";
import { recordPresence } from "./activity";

export type SessionUser = {
    id: string;
    name: string;
    email: string;
    role: "STUDENT" | "PROFESSOR" | "ADMIN";
    /** 26-nov-2026: el ADMIN que está viendo la app como este profesor (solo lectura). */
    impersonatedBy?: { id: string; name: string };
};

const USER_SELECT = { id: true, name: true, email: true, role: true } as const;

export async function getSession(): Promise<SessionUser | null> {
    const cookieStore = await cookies();
    const cookie = cookieStore.get(SESSION_COOKIE_NAME);
    if (cookie?.value) {
        const parsed = await parseSessionCookie(cookie.value);
        if (parsed) {
            const found = await prisma.user.findUnique({ where: { id: parsed.id }, select: { ...USER_SELECT, lastSeenAt: true } });
            if (found) {
                // 27-nov-2026: último acceso y «entradas» (src/lib/activity.ts).
                // Siempre de la cuenta real: el ADMIN que personifica no cuenta
                // como un acceso del profesor.
                const { lastSeenAt, ...user } = found;
                await recordPresence(user.id, lastSeenAt);
                const viewing = user.role === "ADMIN" ? await impersonatedProfessor(cookieStore, user.id) : null;
                if (viewing) return { ...(viewing as SessionUser), impersonatedBy: { id: user.id, name: user.name } };
                return user as SessionUser;
            }
        }
    }

    // 10-sep-2026: STAGE=dev — sin cookie de sesión válida, no se exige
    // login. Se entra automáticamente como el usuario ADMIN (acceso total;
    // además evita los límites de correcciones/tokens, ver correctionLimit.ts).
    // No aplica si ya hay una cookie válida de otro rol (permite seguir
    // probando como profesor/alumno cuando se inicia sesión explícitamente).
    // 27-sep-2026: se ignora en producción (ver src/lib/stage.ts).
    if (isDevStage()) {
        const admin = await prisma.user.findFirst({
            where: { role: "ADMIN" },
            select: { id: true, name: true, email: true, role: true },
        });
        if (admin) return admin as SessionUser;
    }

    return null;
}

/**
 * 26-nov-2026: profesor que el ADMIN está viendo (cookie de personificación
 * válida, firmada para este mismo ADMIN y que apunta a una cuenta PROFESSOR), o null.
 */
async function impersonatedProfessor(cookieStore: Awaited<ReturnType<typeof cookies>>, adminId: string) {
    const value = cookieStore.get(IMPERSONATION_COOKIE_NAME)?.value;
    if (!value) return null;
    const info = await parseImpersonationCookie(value);
    if (!info || info.adminId !== adminId) return null;
    const target = await prisma.user.findUnique({ where: { id: info.targetId }, select: USER_SELECT });
    return target?.role === "PROFESSOR" ? target : null;
}
