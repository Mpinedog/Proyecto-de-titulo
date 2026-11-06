import { describe, expect, it } from "vitest";
import type { BedrockModel } from "@prisma/client";
import { bedrockKeyFromLabel, parseBedrockModelInput } from "./bedrockModelEdit";
import { toModelInfo } from "./bedrockCatalog";
import { canReadScannedPdf, getModel, resolveGenerationParams, scannedExamError, setDynamicModels, supportsToolLoop } from "./models";

const base = { label: "Amazon Nova Pro", modelId: "us.amazon.nova-pro-v1:0", priceInput: "0.8", priceOutput: 3.2 };

describe("parseBedrockModelInput", () => {
    it("arma la clave y pone valores por defecto", () => {
        const r = parseBedrockModelInput(base);
        expect("data" in r && r.data).toEqual({
            key: "amazon-nova-pro", label: "Amazon Nova Pro", modelId: "us.amazon.nova-pro-v1:0", region: null,
            priceInput: 0.8, priceOutput: 3.2, supportsImages: true, documentMode: "texto", supportsTools: false,
            supportsTemperature: true, maxOutputTokens: 8000, enabled: true, notes: null,
        });
    });

    it("en un PATCH la clave no cambia", () => {
        const r = parseBedrockModelInput({ ...base, key: "otra" }, "amazon-nova-pro");
        expect("data" in r && r.data.key).toBe("amazon-nova-pro");
    });

    it("rechaza id con espacios, región, precio y máximo inválidos", () => {
        expect("error" in parseBedrockModelInput({ ...base, modelId: "us.amazon nova" })).toBe(true);
        expect("error" in parseBedrockModelInput({ ...base, modelId: "" })).toBe(true);
        expect("error" in parseBedrockModelInput({ ...base, region: "virginia" })).toBe(true);
        expect("error" in parseBedrockModelInput({ ...base, priceInput: -1 })).toBe(true);
        expect("error" in parseBedrockModelInput({ ...base, maxOutputTokens: 10 })).toBe(true);
        expect("data" in parseBedrockModelInput({ ...base, region: "sa-east-1" })).toBe(true);
    });

    it("clave desde el nombre", () => {
        expect(bedrockKeyFromLabel(" Llama 4 Maverick (17B) ")).toBe("llama-4-maverick-17b");
    });
});

function row(over: Partial<BedrockModel>): BedrockModel {
    return {
        id: "1", key: "nova", label: "Nova", modelId: "us.amazon.nova-pro-v1:0", region: null, priceInput: 1, priceOutput: 4,
        supportsImages: true, documentMode: "texto", supportsTools: false, supportsTemperature: true, maxOutputTokens: 5000,
        enabled: true, notes: null, lastTestAt: null, lastTestOk: null, lastTestMessage: null, createdById: null,
        createdAt: new Date(), updatedAt: new Date(), ...over,
    };
}

describe("modelos de Bedrock en el catálogo", () => {
    it("se registran como bedrock:<clave> con sus capacidades", () => {
        setDynamicModels([toModelInfo(row({})), toModelInfo(row({ key: "claude", documentMode: "visual", supportsTools: true }))]);
        expect(getModel("bedrock:nova")).toMatchObject({ provider: "bedrock", label: "Nova", bedrock: { region: "us-east-2", maxOutputTokens: 5000 } });
        expect(canReadScannedPdf("bedrock:nova")).toBe(false);
        expect(canReadScannedPdf("bedrock:claude")).toBe(true);
        expect(canReadScannedPdf("gemini-3.6-flash")).toBe(true);
        expect(supportsToolLoop("bedrock:nova")).toBe(false);
        expect(supportsToolLoop("bedrock:claude")).toBe(true);
        expect(scannedExamError("bedrock:nova", "document")).toContain("no ve las páginas");
        expect(scannedExamError("bedrock:nova", "image")).toBeNull();
        setDynamicModels([]);
    });

    it("solo envía temperatura; razonamiento y esfuerzo quedan anotados", () => {
        setDynamicModels([toModelInfo(row({}))]);
        const p = resolveGenerationParams("bedrock:nova", { thinking: "adaptive", effort: "high", temperature: 0.1, maxTokens: 1000 });
        expect(p.temperature).toBe(0.1);
        expect(p.effective).toEqual({ thinking: "off", effort: null, temperature: 0.1 });
        expect(p.notes.length).toBe(2);
        setDynamicModels([]);
    });
});
