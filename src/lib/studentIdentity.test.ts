import { describe, expect, it } from "vitest";
import {
    displayStudentEmail,
    isPlaceholderEmail,
    isValidEmail,
    newStudentNameProblem,
    normalizeStudentName,
    placeholderStudentEmail,
    resolveTypedStudent,
} from "./studentIdentity";

const UUID = "3F2504E0-4F89-41D3-9A0C-0305E82C3301";

const ENROLLED = [
    { id: "a", name: "María José Pérez", email: "mjperez@uc.cl" },
    { id: "b", name: "Juan Soto", email: "jsoto@uc.cl" },
    { id: "c", name: "Juan Soto", email: placeholderStudentEmail("c") },
    { id: "d", name: "Ana Rojas", email: "ana.rojas@uc.cl" },
];

describe("correo interno de alumnos sin correo", () => {
    it("es único, válido como correo y reconocible", () => {
        const email = placeholderStudentEmail(UUID);
        expect(email).toBe("sin-correo-3f2504e0-4f89-41d3-9a0c-0305e82c3301@alumnos-sin-correo.examai.invalid");
        expect(isValidEmail(email)).toBe(true);
        expect(isPlaceholderEmail(email)).toBe(true);
        expect(isPlaceholderEmail(email.toUpperCase())).toBe(true);
        expect(placeholderStudentEmail("otro")).not.toBe(email);
    });

    it("no confunde correos reales", () => {
        expect(isPlaceholderEmail("ana.rojas@uc.cl")).toBe(false);
        expect(isPlaceholderEmail("12345678-9@alumnos.examai.cl")).toBe(false);
        expect(isPlaceholderEmail("alumno@examai.invalid")).toBe(false);
    });

    it("se muestra vacío", () => {
        expect(displayStudentEmail(placeholderStudentEmail(UUID))).toBe("");
        expect(displayStudentEmail("ana.rojas@uc.cl")).toBe("ana.rojas@uc.cl");
    });
});

describe("normalizeStudentName", () => {
    it("ignora tildes, mayúsculas, signos y espacios", () => {
        expect(normalizeStudentName("  Pérez, María-José  ")).toBe("perez maria jose");
        expect(normalizeStudentName("MUÑOZ   ñandú")).toBe("munoz nandu");
    });
});

describe("newStudentNameProblem", () => {
    it("acepta nombres normales, cortos incluidos", () => {
        expect(newStudentNameProblem("Li Wei")).toBeNull();
        expect(newStudentNameProblem("Ana")).toBeNull();
    });

    it("rechaza vacíos, sin letras o demasiado largos", () => {
        expect(newStudentNameProblem("   ")).not.toBeNull();
        expect(newStudentNameProblem("A")).not.toBeNull();
        expect(newStudentNameProblem("12345678-9")).not.toBeNull();
        expect(newStudentNameProblem("a".repeat(121))).not.toBeNull();
    });
});

describe("resolveTypedStudent", () => {
    it("vacío", () => {
        expect(resolveTypedStudent("  ", ENROLLED)).toEqual({ kind: "empty" });
    });

    it("encuentra al matriculado por nombre sin importar tildes ni mayúsculas", () => {
        expect(resolveTypedStudent("maria jose perez", ENROLLED)).toEqual({ kind: "enrolled", studentId: "a" });
        expect(resolveTypedStudent("ANA ROJAS ", ENROLLED)).toEqual({ kind: "enrolled", studentId: "d" });
    });

    it("encuentra al matriculado por correo", () => {
        expect(resolveTypedStudent(" JSoto@uc.cl", ENROLLED)).toEqual({ kind: "enrolled", studentId: "b" });
    });

    it("avisa si hay varios matriculados con el mismo nombre", () => {
        expect(resolveTypedStudent("juan soto", ENROLLED)).toEqual({ kind: "ambiguous", count: 2 });
    });

    it("propone un alumno nuevo con el nombre formateado", () => {
        expect(resolveTypedStudent("pedro  gonzález", ENROLLED)).toEqual({ kind: "new", name: "Pedro González" });
    });

    it("un correo que no es de un matriculado no crea a nadie", () => {
        expect(resolveTypedStudent("nadie@uc.cl", ENROLLED).kind).toBe("new");
        expect(resolveTypedStudent("@", ENROLLED).kind).toBe("invalid");
    });

    it("rechaza textos que no son nombres", () => {
        expect(resolveTypedStudent("123", ENROLLED)).toEqual({ kind: "invalid", reason: "Escribe el nombre del alumno." });
    });
});
