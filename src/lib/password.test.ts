import { describe, expect, it } from "vitest";
import { hashPassword, isHashedPassword, verifyHashedPassword } from "./password";

describe("password (scrypt)", () => {
    it("genera hashes con formato scrypt:<salt>:<hash> y salt distinta cada vez", () => {
        const a = hashPassword("demo1234");
        const b = hashPassword("demo1234");
        expect(a).toMatch(/^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
        expect(a).not.toBe(b);
    });

    it("verifica la contraseña correcta y rechaza una incorrecta", () => {
        const stored = hashPassword("contraseña-segura");
        expect(verifyHashedPassword("contraseña-segura", stored)).toBe(true);
        expect(verifyHashedPassword("otra", stored)).toBe(false);
    });

    it("distingue hashes de contraseñas heredadas en texto plano", () => {
        expect(isHashedPassword(hashPassword("x"))).toBe(true);
        expect(isHashedPassword("demo1234")).toBe(false);
        expect(isHashedPassword("scrypt::")).toBe(false);
    });

    it("no acepta un hash mal formado", () => {
        expect(verifyHashedPassword("x", "scrypt:abc")).toBe(false);
        expect(verifyHashedPassword("x", "scrypt:abc:zz")).toBe(false);
    });
});
