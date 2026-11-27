import { describe, expect, it } from "vitest";
import { matchStudentFile } from "./studentFileMatch";

const s = (id: string, name: string, email = `${id}@sin-correo.local`) => ({ id, name, email });

describe("matchStudentFile", () => {
    it("no sugiere a otra alumna solo por el nombre de pila (bug del 27-nov)", () => {
        const enrolled = [s("1", "Ana Soto Vera"), s("2", "Paula Díaz Mora")];
        expect(matchStudentFile("Ana Rojas V.pdf", enrolled)).toEqual({ student: null, level: "none" });
    });

    it("calza con nombre y apellido, en cualquier orden y sin tildes", () => {
        const enrolled = [s("1", "Ana Soto Vera"), s("2", "Paula Díaz Mora")];
        expect(matchStudentFile("Diaz_Paula.pdf", enrolled)).toEqual({ student: enrolled[1], level: "high" });
        expect(matchStudentFile("Ana Soto V.pdf", enrolled).student?.id).toBe("1");
    });

    it("con una sola palabra en el archivo basta un apellido", () => {
        const enrolled = [s("1", "Ana Soto Vera"), s("2", "Paula Díaz Mora")];
        expect(matchStudentFile("Mora.pdf", enrolled)).toEqual({ student: enrolled[1], level: "low" });
    });

    it("nombre todo junto (CamScanner renombrado)", () => {
        const enrolled = [s("1", "Clemente Andrés Balbi Capellaro")];
        expect(matchStudentFile("balbicapellaroclementeandres.pdf", enrolled)).toEqual({ student: enrolled[0], level: "high" });
    });

    it("si dos alumnos empatan, no sugiere ninguno", () => {
        const enrolled = [s("1", "Juan Pérez Soto"), s("2", "Juan Pérez Rojas")];
        expect(matchStudentFile("Juan Perez.pdf", enrolled).student).toBeNull();
    });

    it("folios: el número tiene que ser el mismo", () => {
        const enrolled = [s("1", "Folio 01"), s("4", "Folio 04")];
        expect(matchStudentFile("Folio_04.pdf", enrolled).student?.id).toBe("4");
        expect(matchStudentFile("Folio_07.pdf", enrolled).student).toBeNull();
    });

    it("RUT en el nombre del archivo", () => {
        const enrolled = [s("1", "Ana Soto Vera", "12345678-5@alumnos.examai.cl")];
        expect(matchStudentFile("12.345.678-5 prueba.pdf", enrolled)).toEqual({ student: enrolled[0], level: "rut" });
    });

    it("un archivo genérico no calza con nadie", () => {
        expect(matchStudentFile("CamScanner 09-10-2026.pdf", [s("1", "Ana Soto Vera")]).student).toBeNull();
    });
});
