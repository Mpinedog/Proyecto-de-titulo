import { prisma } from "./prisma";

// 11-oct-2026: límite de intentos de login contra fuerza bruta. La app es
// pública, y antes /api/auth/login aceptaba contraseñas sin límite.
//
// Se guardan solo los intentos FALLIDOS (tabla login_attempts) y se cuentan en
// una ventana de 15 minutos, por correo (frena adivinar la contraseña de una
// cuenta) y por IP (frena probar muchas cuentas desde un mismo origen). Va en
// la base y no en memoria porque en Vercel cada request puede caer en una
// instancia distinta.
//
// Si la tabla no existe o la base falla, el login sigue funcionando (fail-open):
// el límite es una protección adicional y no debe dejar a nadie afuera.

export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILURES_PER_EMAIL = 5;
export const MAX_FAILURES_PER_IP = 20;
const CLEANUP_AFTER_MS = 24 * 60 * 60 * 1000;

/** IP del cliente. En Vercel, x-forwarded-for la fija la plataforma (no la puede falsear el cliente). */
export function clientIp(headers: Headers): string {
    const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    return (forwarded || headers.get("x-real-ip") || "desconocida").slice(0, 64);
}

/**
 * Segundos que faltan para poder volver a intentar, o 0 si se puede ahora.
 * `failures` son las fechas de los intentos fallidos dentro de la ventana, de
 * la más antigua a la más reciente.
 */
export function retryAfterSeconds(failures: Date[], max: number, now: number): number {
    if (failures.length < max) return 0;
    // Se libera cuando el intento que completó el cupo sale de la ventana.
    const unlockAt = failures[failures.length - max].getTime() + LOGIN_WINDOW_MS;
    return Math.max(0, Math.ceil((unlockAt - now) / 1000));
}

async function recentFailures(where: { email: string } | { ip: string }, since: Date, max: number): Promise<Date[]> {
    const rows = await prisma.loginAttempt.findMany({
        where: { ...where, createdAt: { gte: since } },
        orderBy: { createdAt: "desc" },
        take: max,
        select: { createdAt: true },
    });
    return rows.map((r) => r.createdAt).reverse();
}

/** 0 si el login puede intentarse; si no, los segundos de espera. */
export async function loginBlockedFor(email: string, ip: string): Promise<number> {
    try {
        const now = Date.now();
        const since = new Date(now - LOGIN_WINDOW_MS);
        const [byEmail, byIp] = await Promise.all([
            recentFailures({ email }, since, MAX_FAILURES_PER_EMAIL),
            recentFailures({ ip }, since, MAX_FAILURES_PER_IP),
        ]);
        return Math.max(
            retryAfterSeconds(byEmail, MAX_FAILURES_PER_EMAIL, now),
            retryAfterSeconds(byIp, MAX_FAILURES_PER_IP, now),
        );
    } catch (e) {
        console.warn("[loginRateLimit] no se pudo verificar el límite; se deja pasar", e);
        return 0;
    }
}

export async function recordLoginFailure(email: string, ip: string): Promise<void> {
    try {
        await prisma.loginAttempt.create({ data: { email, ip } });
        // Limpieza ocasional de filas viejas, sin cron.
        if (Math.random() < 0.1) {
            await prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - CLEANUP_AFTER_MS) } } });
        }
    } catch (e) {
        console.warn("[loginRateLimit] no se pudo registrar el intento fallido", e);
    }
}

export async function clearLoginFailures(email: string): Promise<void> {
    try {
        await prisma.loginAttempt.deleteMany({ where: { email } });
    } catch (e) {
        console.warn("[loginRateLimit] no se pudieron limpiar los intentos", e);
    }
}
