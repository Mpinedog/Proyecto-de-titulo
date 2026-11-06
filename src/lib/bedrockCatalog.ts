import type { BedrockModel } from "@prisma/client";
import { BEDROCK_PREFIX, setDynamicModels, type ModelInfo } from "./models";
import { prisma } from "./prisma";

// 06-nov-2026: registra en el catálogo (models.ts) los modelos de Bedrock que
// el ADMIN agregó en /admin/modelos. Se llama antes de usar getModel() en el
// servidor (runLlm, getRoutingPolicies y las rutas que listan modelos). Caché
// corta: en Vercel cada instancia la carga por su cuenta y un cambio se ve en
// a lo más CACHE_MS en todas.

const CACHE_MS = 30_000;
let loadedAt = 0;
let loading: Promise<void> | null = null;

export const DEFAULT_BEDROCK_REGION = "us-east-2";

export function bedrockRegion(row: { region: string | null }): string {
    return row.region?.trim() || process.env.BEDROCK_REGION?.trim() || DEFAULT_BEDROCK_REGION;
}

/** Fila de la base → entrada del catálogo. Las deshabilitadas no se registran. */
export function toModelInfo(row: BedrockModel): ModelInfo {
    return {
        id: `${BEDROCK_PREFIX}${row.key}`,
        label: row.label,
        provider: "bedrock",
        generation: "actual",
        preview: true,
        pricing: { input: row.priceInput, output: row.priceOutput, cacheWrite: row.priceInput, cacheRead: row.priceInput },
        pricingNote: "Precio declarado al agregar el modelo en /admin/modelos.",
        supportsTemperature: row.supportsTemperature,
        thinkingStyle: "adaptive",
        thinksByDefault: false,
        canDisableThinking: true,
        thinkingHiddenByDefault: false,
        efforts: [],
        bedrock: {
            modelId: row.modelId,
            region: bedrockRegion(row),
            supportsImages: row.supportsImages,
            documentMode: row.documentMode === "visual" ? "visual" : row.documentMode === "no" ? "no" : "texto",
            supportsTools: row.supportsTools,
            maxOutputTokens: row.maxOutputTokens,
        },
    };
}

/** Carga (o recarga) los modelos de Bedrock en el catálogo. Nunca lanza: sin base, el catálogo queda con los fijos. */
export async function ensureModelCatalog(force = false): Promise<void> {
    if (!force && Date.now() - loadedAt < CACHE_MS) return;
    if (loading && !force) return loading;
    loading = (async () => {
        try {
            const rows = await prisma.bedrockModel.findMany({ where: { enabled: true }, orderBy: { label: "asc" } });
            setDynamicModels(rows.map(toModelInfo));
            loadedAt = Date.now();
        } catch (e) {
            console.error("[bedrockCatalog] no se pudieron cargar los modelos de Bedrock", e);
        } finally {
            loading = null;
        }
    })();
    return loading;
}
