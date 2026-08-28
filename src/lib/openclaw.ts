type OpenClawCriterion = {
    criterio: string;
    puntajeMaximo: number;
};

type OpenClawRequest = {
    prueba: string;
    rubricaTexto: string;
    rubrica?: OpenClawCriterion[];
};

type OpenClawEvaluation = {
    puntajeObtenido: number;
    puntajeMaximo: number;
    retroalimentacion: string;
    detalle?: Array<{
        criterio: string;
        puntaje: number;
        puntajeMaximo: number;
        comentario?: string;
    }>;
};

function extractNumber(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }

    if (typeof value === "string") {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }

    return null;
}

function readValue(obj: Record<string, unknown>, keys: string[]): unknown {
    for (const key of keys) {
        if (key in obj) {
            return obj[key];
        }
    }

    return undefined;
}

function parseOpenClawResponse(raw: unknown): OpenClawEvaluation | null {
    const candidate =
        (raw && typeof raw === "object" && "result" in raw && (raw as Record<string, unknown>).result) ||
        (raw && typeof raw === "object" && "output" in raw && (raw as Record<string, unknown>).output) ||
        raw;

    if (!candidate || typeof candidate !== "object") {
        return null;
    }

    const normalized = candidate as Record<string, unknown>;
    const puntajeObtenido = extractNumber(
        readValue(normalized, ["puntajeObtenido", "puntaje_obtenido", "scoreObtained", "score_obtained", "totalScore"]),
    );
    const puntajeMaximo = extractNumber(
        readValue(normalized, ["puntajeMaximo", "puntaje_maximo", "maxScore", "scoreMax", "max_points"]),
    );

    if (puntajeObtenido === null || puntajeMaximo === null || puntajeMaximo <= 0) {
        return null;
    }

    const retroalimentacion =
        typeof readValue(normalized, ["retroalimentacion", "feedback", "comentario"]) === "string"
            ? String(readValue(normalized, ["retroalimentacion", "feedback", "comentario"]))
            : "";

    const detailRaw = readValue(normalized, ["detalle", "criteria", "criterios"]);
    const detalle = Array.isArray(detailRaw)
        ? detailRaw
            .filter((item) => !!item && typeof item === "object")
            .map((item) => {
                const data = item as Record<string, unknown>;
                const criterio = typeof data.criterio === "string" ? data.criterio : "Criterio";
                const puntaje = extractNumber(readValue(data, ["puntaje", "score", "points"])) ?? 0;
                const maxItem = extractNumber(readValue(data, ["puntajeMaximo", "maxScore", "max_points"])) ?? 0;
                const comentario = typeof data.comentario === "string" ? data.comentario : undefined;
                return {
                    criterio,
                    puntaje,
                    puntajeMaximo: maxItem,
                    comentario,
                };
            })
        : undefined;

    return {
        puntajeObtenido,
        puntajeMaximo,
        retroalimentacion,
        detalle,
    };
}

export async function evaluateWithOpenClaw(payload: OpenClawRequest): Promise<OpenClawEvaluation> {
    const apiUrl = process.env.OPENCLAW_API_URL;
    const apiKey = process.env.OPENCLAW_API_KEY;
    const agentId = process.env.OPENCLAW_AGENT_ID || "grade-exam";

    if (!apiUrl) {
        throw new Error("OPENCLAW_API_URL no esta configurada");
    }

    const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
            agentId,
            input: {
                prueba: payload.prueba,
                rubricaTexto: payload.rubricaTexto,
                rubrica: payload.rubrica,
            },
            instructions:
                "Evalua la prueba del estudiante usando la rubrica. Responde SOLO JSON con puntajeObtenido, puntajeMaximo, retroalimentacion y detalle[].",
        }),
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Error OpenCLAW (${response.status}): ${errorText}`);
    }

    const raw = await response.json();
    const parsed = parseOpenClawResponse(raw);

    if (!parsed) {
        throw new Error("La respuesta de OpenCLAW no contiene puntajeObtenido y puntajeMaximo validos");
    }

    return parsed;
}
