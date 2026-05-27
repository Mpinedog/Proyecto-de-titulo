export type DashboardRecord = {
    id: string;
    courseId: string;
    evaluationId: string;
    apellido: string;
    nombre: string;
    fileName: string;
    textoExtraido: string;
    createdAt: Date;
    course: {
        name: string;
    };
    evaluation: {
        name: string;
    };
};

export type ParsedAnswer = {
    n: number;
    text: string;
    score: string;
    status: string;
    feedback: string;
};

function extractValue(text: string, key: string): string {
    const pattern = new RegExp(`${key}\\s*[:=]\\s*([^|]+)`, "i");
    const match = text.match(pattern);
    return match?.[1]?.trim() ?? "";
}

export function parseScore(text: string): number | null {
    const rawScore = extractValue(text, "PUNTAJE").replace(",", ".");
    const parsed = Number(rawScore);
    return Number.isFinite(parsed) ? parsed : null;
}

export function parsePercentage(text: string): number | null {
    const rawPercentage = extractValue(text, "PORCENTAJE").replace(",", ".");
    const parsed = Number(rawPercentage);
    return Number.isFinite(parsed) ? parsed : null;
}

export function parseGeneralFeedback(text: string): string {
    return extractValue(text, "RETROALIMENTACION");
}

export function parseAnswers(text: string): ParsedAnswer[] {
    return [1, 2, 3]
        .map((n) => {
            const answer = extractValue(text, `RESP${n}`);
            if (!answer) return null;

            return {
                n,
                text: answer,
                score: extractValue(text, `SCORE${n}`) || "-",
                status: extractValue(text, `STATUS${n}`) || "Pendiente",
                feedback: extractValue(text, `FEEDBACK${n}`) || "Sin feedback",
            };
        })
        .filter((answer): answer is ParsedAnswer => answer !== null);
}

export function formatDate(value: Date): string {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

export function formatTime(value: Date): string {
    return new Intl.DateTimeFormat("es-CL", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    }).format(value);
}

export function formatStudentName(record: Pick<DashboardRecord, "nombre" | "apellido">): string {
    return `${record.nombre} ${record.apellido}`;
}

export function getExamStatus(text: string): "Completado" | "Procesando" {
    return parseScore(text) === null ? "Procesando" : "Completado";
}