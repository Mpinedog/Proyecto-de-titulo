import { describe, expect, it } from "vitest";
import { courseAccess } from "./authz";

// 25-nov-2026: regla de acceso a un curso con profesores con acceso (CourseCollaborator).
describe("courseAccess", () => {
    const course = { professorId: "prof-a", collaboratorIds: ["prof-b"] };

    it("el ADMIN tiene acceso a todos los cursos", () => {
        expect(courseAccess({ id: "admin-1", role: "ADMIN" }, course)).toBe("admin");
    });

    it("el profesor a cargo es dueño", () => {
        expect(courseAccess({ id: "prof-a", role: "PROFESSOR" }, course)).toBe("owner");
    });

    it("un profesor con acceso es colaborador", () => {
        expect(courseAccess({ id: "prof-b", role: "PROFESSOR" }, course)).toBe("collaborator");
    });

    it("otro profesor no tiene acceso", () => {
        expect(courseAccess({ id: "prof-c", role: "PROFESSOR" }, course)).toBeNull();
    });

    it("un alumno nunca tiene acceso, aunque su id figure en el curso", () => {
        expect(courseAccess({ id: "prof-a", role: "STUDENT" }, course)).toBeNull();
        expect(courseAccess({ id: "prof-b", role: "STUDENT" }, course)).toBeNull();
    });
});
