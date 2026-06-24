import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { parseSessionCookie } from "./session";

export type SessionUser = {
    id: string;
    name: string;
    email: string;
    role: "STUDENT" | "PROFESSOR" | "ADMIN";
};

export async function getSession(): Promise<SessionUser | null> {
    const cookieStore = await cookies();
    const cookie = cookieStore.get("examai_session");
    if (!cookie?.value) return null;
    const parsed = parseSessionCookie(cookie.value);
    if (!parsed) return null;
    const user = await prisma.user.findUnique({
        where: { id: parsed.id },
        select: { id: true, name: true, email: true, role: true },
    });
    return user as SessionUser | null;
}
