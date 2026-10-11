import { describe, expect, it } from "vitest";
import {
    assessmentIdFromFolder,
    contentTypeFor,
    parseUploadUrl,
    pautaFolder,
    submissionsFolder,
} from "./storage";

// Las URLs lógicas "/uploads/<carpeta>/<archivo>" llegan desde el cliente:
// parseUploadUrl es la barrera que impide leer o escribir fuera de la carpeta
// de la evaluación.
describe("parseUploadUrl", () => {
    it("acepta una URL válida", () => {
        expect(parseUploadUrl("/uploads/abc-123/1700000000-ab12cd34-prueba.pdf")).toEqual({
            folder: "abc-123",
            name: "1700000000-ab12cd34-prueba.pdf",
        });
    });

    it("rechaza rutas con .. o segmentos de más", () => {
        expect(parseUploadUrl("/uploads/../secreto.pdf")).toBeNull();
        expect(parseUploadUrl("/uploads/abc/../../etc/passwd")).toBeNull();
        expect(parseUploadUrl("/uploads/abc/sub/archivo.pdf")).toBeNull();
        expect(parseUploadUrl("/uploads/abc/archivo..pdf")).toBeNull();
    });

    it("rechaza otros prefijos y caracteres raros", () => {
        expect(parseUploadUrl("/public/abc/archivo.pdf")).toBeNull();
        expect(parseUploadUrl("https://evil.com/uploads/abc/x.pdf")).toBeNull();
        expect(parseUploadUrl("/uploads/abc/arch ivo.pdf")).toBeNull();
        expect(parseUploadUrl("/uploads/abc/.oculto")).toBeNull();
        expect(parseUploadUrl("/uploads/abc/")).toBeNull();
    });
});

describe("carpetas de una evaluación", () => {
    it("entregas en <id> y pauta en rubric-<id>", () => {
        expect(submissionsFolder("eval-1")).toBe("eval-1");
        expect(pautaFolder("eval-1")).toBe("rubric-eval-1");
    });

    it("assessmentIdFromFolder recupera el id de ambas carpetas", () => {
        expect(assessmentIdFromFolder("eval-1")).toBe("eval-1");
        expect(assessmentIdFromFolder("rubric-eval-1")).toBe("eval-1");
        expect(assessmentIdFromFolder("eval_1")).toBeNull();
    });
});

describe("contentTypeFor", () => {
    it("reconoce PDF e imágenes, sin importar mayúsculas", () => {
        expect(contentTypeFor("a.pdf")).toBe("application/pdf");
        expect(contentTypeFor("a.JPG")).toBe("image/jpeg");
        expect(contentTypeFor("a.png")).toBe("image/png");
    });

    it("devuelve octet-stream para lo demás (el presign lo rechaza)", () => {
        expect(contentTypeFor("a.exe")).toBe("application/octet-stream");
        expect(contentTypeFor("sin-extension")).toBe("application/octet-stream");
    });
});
