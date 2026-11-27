import { beforeAll, describe, expect, it } from "vitest";

// 26-nov-2026: cookie de personificación (ver session.ts). La clave se fija
// antes de importar el módulo porque getKey() la lee una sola vez.
let s: typeof import("./session");
beforeAll(async () => {
    process.env.SESSION_SECRET = "x".repeat(40);
    s = await import("./session");
});

describe("cookie de personificación", () => {
    it("se lee de vuelta con el admin y el profesor", async () => {
        const value = await s.buildImpersonationCookie("admin-1", "prof-1");
        expect(await s.parseImpersonationCookie(value)).toEqual({ adminId: "admin-1", targetId: "prof-1" });
    });

    it("rechaza una cookie alterada", async () => {
        const value = await s.buildImpersonationCookie("admin-1", "prof-1");
        const [payload, sig] = value.split(".");
        const forged = Buffer.from(JSON.stringify({ kind: "impersonation", adminId: "admin-1", targetId: "otro", exp: 9e9 })).toString("base64url");
        expect(await s.parseImpersonationCookie(`${forged}.${sig}`)).toBeNull();
        expect(await s.parseImpersonationCookie(`${payload}.${sig}x`)).toBeNull();
        expect(await s.parseImpersonationCookie("basura")).toBeNull();
    });

    it("no acepta una cookie de sesión como de personificación ni al revés", async () => {
        const session = await s.buildSessionCookie("admin-1", "ADMIN", "Admin");
        expect(await s.parseImpersonationCookie(session)).toBeNull();
        const impersonation = await s.buildImpersonationCookie("admin-1", "prof-1");
        expect(await s.parseSessionCookie(impersonation)).toBeNull();
    });

    it("solo GET, HEAD y OPTIONS cuentan como lectura", () => {
        expect(["GET", "HEAD", "OPTIONS"].every(s.isReadOnlyMethod)).toBe(true);
        expect(["POST", "PUT", "PATCH", "DELETE"].some(s.isReadOnlyMethod)).toBe(false);
    });
});
