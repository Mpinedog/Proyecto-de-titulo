import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { parseSessionCookie, SESSION_COOKIE_NAME } from "./session";
import { isDevStage } from "./stage";

export type SessionUser = {
    id: string;
    name: string;
    email: string;
    role: "STUDENT" | "PROFESSOR" | "ADMIN";
};

export async function getSession(): Promise<SessionUser | null> {
    const cookieStore = await cookies();
    const cookie = cookieStore.get(SESSION_COOKIE_NAME);
    if (cookie?.value) {
        const parsed = await parseSessionCookie(cookie.value);
        if (parsed) {
            const user = await prisma.user.findUnique({
                where: { id: parsed.id },
                select: { id: true, name: true, email: true, role: true },
            });
            if (user) return user as SessionUser;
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
