import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { samplePdf, samplePng } from "./bedrockProbe";

describe("muestras de la prueba de Bedrock", () => {
    it("el PNG es válido: firma, IHDR de 64×64 y datos que se descomprimen", () => {
        const png = Buffer.from(samplePng(), "base64");
        expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        expect(png.subarray(12, 16).toString("ascii")).toBe("IHDR");
        expect(png.readUInt32BE(16)).toBe(64);
        const idatLen = png.readUInt32BE(33);
        expect(png.subarray(37, 41).toString("ascii")).toBe("IDAT");
        expect(inflateSync(png.subarray(41, 41 + idatLen)).length).toBe(64 * (1 + 64 * 3));
    });

    it("el PDF tiene la tabla xref con los offsets correctos", () => {
        const pdf = Buffer.from(samplePdf(), "base64").toString("latin1");
        expect(pdf.startsWith("%PDF-1.4")).toBe(true);
        const startxref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
        expect(pdf.slice(startxref, startxref + 4)).toBe("xref");
        const offsets = [...pdf.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
        offsets.forEach((o, i) => expect(pdf.slice(o).startsWith(`${i + 1} 0 obj\n`)).toBe(true));
        expect(pdf).toContain("(Codigo de prueba: 4271)");
    });
});
