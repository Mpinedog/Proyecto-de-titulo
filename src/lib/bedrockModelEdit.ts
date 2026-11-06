// 06-nov-2026: validación de las fichas de modelos de Bedrock que el ADMIN
// agrega en /admin/modelos (tabla bedrock_models). Puro, para testearlo.

export interface BedrockModelInput {
    key: string;
    label: string;
    modelId: string;
    region: string | null;
    priceInput: number;
    priceOutput: number;
    supportsImages: boolean;
    documentMode: "no" | "texto" | "visual";
    supportsTools: boolean;
    supportsTemperature: boolean;
    maxOutputTokens: number;
    enabled: boolean;
    notes: string | null;
}

export const BEDROCK_KEY = /^[a-z0-9][a-z0-9_.-]{1,59}$/;
const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;

/** Clave a partir del nombre: "Amazon Nova Pro" → "amazon-nova-pro". */
export function bedrockKeyFromLabel(label: string): string {
    return label
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9.]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60);
}

/**
 * Valida el cuerpo de un POST/PATCH. `current` = la clave existente (en un
 * PATCH la clave no cambia: la usan la tabla de ruteo y las corridas).
 */
export function parseBedrockModelInput(body: unknown, currentKey?: string): { data: BedrockModelInput } | { error: string } {
    if (!body || typeof body !== "object") return { error: "Cuerpo inválido." };
    const b = body as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

    const label = str(b.label).slice(0, 80);
    if (!label) return { error: "Ponle un nombre al modelo." };
    const key = currentKey ?? (str(b.key) || bedrockKeyFromLabel(label));
    if (!BEDROCK_KEY.test(key)) return { error: "La clave solo puede tener minúsculas, números, punto, guion y guion bajo (2 a 60 caracteres)." };

    const modelId = str(b.modelId);
    if (!modelId) return { error: "Falta el id del modelo en Bedrock (p. ej. us.amazon.nova-pro-v1:0)." };
    if (modelId.length > 300 || /\s/.test(modelId)) return { error: "El id del modelo no puede tener espacios." };

    const region = str(b.region) || null;
    if (region && !REGION.test(region)) return { error: "Región inválida (p. ej. us-east-2, us-west-2, sa-east-1)." };

    const price = (v: unknown, name: string): number | string => {
        const n = v === "" || v === null || v === undefined ? 0 : Number(v);
        if (!Number.isFinite(n) || n < 0 || n > 1000) return `El precio de ${name} va de 0 a 1000 US$ por millón de tokens.`;
        return n;
    };
    const priceInput = price(b.priceInput, "entrada");
    if (typeof priceInput === "string") return { error: priceInput };
    const priceOutput = price(b.priceOutput, "salida");
    if (typeof priceOutput === "string") return { error: priceOutput };

    const documentMode = b.documentMode === "no" || b.documentMode === "visual" ? b.documentMode : "texto";
    const maxOutputTokens = b.maxOutputTokens === undefined || b.maxOutputTokens === "" ? 8000 : Number(b.maxOutputTokens);
    if (!Number.isInteger(maxOutputTokens) || maxOutputTokens < 256 || maxOutputTokens > 200000) {
        return { error: "El máximo de salida va de 256 a 200.000 tokens (entero)." };
    }

    return {
        data: {
            key,
            label,
            modelId,
            region,
            priceInput,
            priceOutput,
            supportsImages: b.supportsImages !== false,
            documentMode,
            supportsTools: b.supportsTools === true,
            supportsTemperature: b.supportsTemperature !== false,
            maxOutputTokens,
            enabled: b.enabled !== false,
            notes: str(b.notes).slice(0, 2000) || null,
        },
    };
}
