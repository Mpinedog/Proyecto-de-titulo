import { describe, expect, it } from "vitest";
import { ACTIVITY_ACTIONS, CLIENT_REPORTED_ACTIONS, activityLabel, isActivityAction, presenceUpdate } from "./activity";
import { buildActivityWhere, chileDayStart, describeDetails, parseActivityFilters, timeAgo } from "../app/(panel)/admin/activityView";

describe("presenceUpdate", () => {
    const now = new Date("2026-11-27T15:00:00Z");
    it("primera vez: actualiza y cuenta una entrada", () => {
        expect(presenceUpdate(null, now)).toEqual({ touch: true, visit: true });
    });
    it("menos de 5 min: no escribe", () => {
        expect(presenceUpdate(new Date(now.getTime() - 2 * 60_000), now)).toEqual({ touch: false, visit: false });
    });
    it("entre 5 y 30 min: actualiza sin contar entrada", () => {
        expect(presenceUpdate(new Date(now.getTime() - 10 * 60_000), now)).toEqual({ touch: true, visit: false });
    });
    it("30 min o más: nueva entrada", () => {
        expect(presenceUpdate(new Date(now.getTime() - 45 * 60_000), now)).toEqual({ touch: true, visit: true });
    });
});

describe("acciones", () => {
    it("reconoce las acciones conocidas", () => {
        expect(isActivityAction("grading.ai")).toBe(true);
        expect(isActivityAction("toString")).toBe(false);
        expect(isActivityAction("algo.raro")).toBe(false);
        expect(activityLabel("algo.raro")).toBe("algo.raro");
    });
    it("el cliente solo puede informar acciones del navegador", () => {
        expect(CLIENT_REPORTED_ACTIONS).toEqual(["export.excel"]);
        for (const a of CLIENT_REPORTED_ACTIONS) expect(ACTIVITY_ACTIONS[a]).toBeDefined();
    });
});

describe("filtros", () => {
    it("ignora valores inválidos", () => {
        expect(parseActivityFilters({ tipo: "nada", desde: "ayer", hasta: "2026-11-27" })).toEqual({
            usuario: undefined, tipo: undefined, desde: undefined, hasta: "2026-11-27",
        });
    });
    it("inicio del día en hora de Chile (verano, UTC-3)", () => {
        expect(chileDayStart("2026-11-27").toISOString()).toBe("2026-11-27T03:00:00.000Z");
    });
    it("inicio del día en hora de Chile (invierno, UTC-4)", () => {
        expect(chileDayStart("2026-07-01").toISOString()).toBe("2026-07-01T04:00:00.000Z");
    });
    it("filtra por grupo de acciones y por rango que incluye el día final", () => {
        const where = buildActivityWhere({ tipo: "correccion", desde: "2026-11-01", hasta: "2026-11-27" });
        expect((where.action as { in: string[] }).in).toContain("grading.ai");
        expect((where.action as { in: string[] }).in).not.toContain("auth.login");
        expect(where.createdAt).toEqual({ gte: new Date("2026-11-01T03:00:00Z"), lt: new Date("2026-11-28T03:00:00Z") });
    });
});

describe("textos", () => {
    it("resume una corrección", () => {
        expect(describeDetails("grading.ai", { grade: 5.25, via: "lote", ms: 41000 })).toMatch(/^nota 5\.3 · .*en lote · 41 s$/);
    });
    it("resume un ingreso de exámenes", () => {
        expect(describeDetails("submissions.uploaded", { count: 36, errors: 0 })).toBe("36 exámenes");
        expect(describeDetails("course.student_removed", { count: 1 })).toBe("1 alumno");
    });
    it("sin detalle, vacío", () => {
        expect(describeDetails("auth.login", null)).toBe("");
    });
    it("tiempo relativo", () => {
        const now = new Date("2026-11-27T15:00:00Z");
        expect(timeAgo(null, now)).toBe("Nunca");
        expect(timeAgo(new Date("2026-11-27T14:50:00Z"), now)).toBe("Hace 10 min");
        expect(timeAgo(new Date("2026-11-25T15:00:00Z"), now)).toBe("Hace 2 días");
    });
});
