// 06-nov-2026: helpers de fetch de la corrección rápida (QuickGrading y PromptConfig).

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, init);
    const body = await res.json().catch(() => null);
    if (!body?.success) throw new Error(body?.error ?? `Error ${res.status}`);
    return body as T;
}

export const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
