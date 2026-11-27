import { createHmac, timingSafeEqual } from "node:crypto";

// 27-nov-2026: clave para que solo el propio servidor pueda llamar a
// /api/grading-jobs/[id]/process (ver gradingJobs.ts). Se deriva de
// SESSION_SECRET y del id del trabajo: sirve para un solo trabajo.

export function jobKey(jobId: string): string {
    const secret = process.env.SESSION_SECRET;
    if (!secret) throw new Error("SESSION_SECRET no está configurada");
    return createHmac("sha256", secret).update(`grading-job:${jobId}`).digest("hex");
}

export function isValidJobKey(jobId: string, key: string | null): boolean {
    if (!key) return false;
    const expected = Buffer.from(jobKey(jobId));
    const given = Buffer.from(key);
    return expected.length === given.length && timingSafeEqual(expected, given);
}
