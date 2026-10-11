import { describe, expect, it } from "vitest";
import { LOGIN_WINDOW_MS, clientIp, retryAfterSeconds } from "./loginRateLimit";

const NOW = Date.UTC(2026, 9, 11, 15, 0, 0);
const minutesAgo = (m: number) => new Date(NOW - m * 60_000);

describe("retryAfterSeconds", () => {
    it("deja pasar mientras no se llega al máximo", () => {
        expect(retryAfterSeconds([], 5, NOW)).toBe(0);
        expect(retryAfterSeconds([minutesAgo(3), minutesAgo(2), minutesAgo(1)], 5, NOW)).toBe(0);
    });

    it("bloquea al llegar al máximo hasta que el intento más antiguo del cupo sale de la ventana", () => {
        const failures = [minutesAgo(10), minutesAgo(8), minutesAgo(6), minutesAgo(4), minutesAgo(2)];
        // El más antiguo fue hace 10 min; la ventana es de 15 → faltan 5 min.
        expect(retryAfterSeconds(failures, 5, NOW)).toBe(5 * 60);
    });

    it("con más fallos que el máximo usa el que completó el cupo", () => {
        const failures = [minutesAgo(14), minutesAgo(12), minutesAgo(3), minutesAgo(2), minutesAgo(1)];
        expect(retryAfterSeconds(failures, 3, NOW)).toBe(12 * 60);
    });

    it("nunca devuelve negativo", () => {
        const failures = [new Date(NOW - LOGIN_WINDOW_MS - 1000), minutesAgo(1)];
        expect(retryAfterSeconds(failures, 2, NOW)).toBe(0);
    });
});

describe("clientIp", () => {
    it("toma la primera IP de x-forwarded-for", () => {
        expect(clientIp(new Headers({ "x-forwarded-for": "200.1.2.3, 10.0.0.1" }))).toBe("200.1.2.3");
    });

    it("usa x-real-ip o un valor fijo si no hay encabezados", () => {
        expect(clientIp(new Headers({ "x-real-ip": "200.9.9.9" }))).toBe("200.9.9.9");
        expect(clientIp(new Headers())).toBe("desconocida");
    });
});
