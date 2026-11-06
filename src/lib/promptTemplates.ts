// 06-nov-2026: validación de la biblioteca de prompts (/api/admin/prompt-templates).

export const PROMPT_KINDS = ["correccion", "transcripcion"] as const;
const MAX_CHARS = 30000;

export function parseTemplateBody(body: Record<string, unknown> | null) {
    if (!body) return { error: "Cuerpo inválido." } as const;
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
    const kind = typeof body.kind === "string" ? body.kind : "";
    const system = typeof body.system === "string" ? body.system.trim() : "";
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 2000) : null;
    if (!name) return { error: "Ponle un nombre al prompt." } as const;
    if (!(PROMPT_KINDS as readonly string[]).includes(kind)) return { error: "Tipo de prompt desconocido." } as const;
    if (!system && !prompt) return { error: "El prompt está vacío." } as const;
    if (system.length > MAX_CHARS || prompt.length > MAX_CHARS) return { error: "El prompt es demasiado largo (máx. 30.000 caracteres)." } as const;
    return { data: { name, kind, system, prompt, notes } } as const;
}
