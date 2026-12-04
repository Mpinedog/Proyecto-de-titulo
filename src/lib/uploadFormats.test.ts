import { describe, expect, it } from "vitest";
import { GRADABLE_ACCEPT, isGradableFileName, unsupportedFormatMessage } from "./uploadFormats";

describe("uploadFormats", () => {
    it("acepta PDF e imágenes, sin importar mayúsculas", () => {
        for (const f of ["pauta.pdf", "Examen.PDF", "foto.jpg", "foto.JPEG", "a.png", "a.webp", "a.gif", "/uploads/x/123-ab-pauta.pdf"]) {
            expect(isGradableFileName(f)).toBe(true);
        }
    });

    it("rechaza Word y otros formatos", () => {
        for (const f of ["Pauta Examen.docx", "pauta.doc", "notas.xlsx", "sin_extension", "", null, undefined]) {
            expect(isGradableFileName(f)).toBe(false);
        }
    });

    it("Word: dice cómo exportarlo a PDF", () => {
        expect(unsupportedFormatMessage("Pauta Examen Antropología Médica 2026.docx")).toMatch(/Word.*PDF/);
        expect(unsupportedFormatMessage("pauta.doc")).toMatch(/Word/);
    });

    it("otros formatos: pide PDF o imagen; los válidos no tienen mensaje", () => {
        expect(unsupportedFormatMessage("notas.xlsx")).toMatch(/\.xlsx.*PDF o una imagen/);
        expect(unsupportedFormatMessage("pauta.pdf")).toBeNull();
    });

    it("el accept de los formularios no incluye Word", () => {
        expect(GRADABLE_ACCEPT).toBe(".pdf,.jpg,.jpeg,.png,.webp,.gif");
    });
});
