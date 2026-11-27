// 27-sep-2026: la cookie de sesión va firmada con HMAC-SHA256. Antes era
// `id:role:name` en texto plano: cualquiera que conociera el id de un usuario
// (los ids viajan en URLs y respuestas de la API) podía fabricarse la cookie
// y entrar como esa persona.
//
// Formato: base64url(JSON { id, role, name, exp }) + "." + base64url(firma).
// `exp` (segundos Unix) hace que la sesión venza del lado del servidor aunque
// el navegador conserve la cookie.
//
// Usa Web Crypto (`crypto.subtle`) y no `node:crypto` porque esto también
// corre en `src/proxy.ts`; Web Crypto funciona en cualquier runtime.

export type SessionInfo = { id: string; role: string; name: string };

export const SESSION_COOKIE_NAME = "examai_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

let keyPromise: Promise<CryptoKey> | null = null;

function getKey(): Promise<CryptoKey> {
    if (!keyPromise) {
        const secret = process.env.SESSION_SECRET;
        if (!secret || secret.length < 32) {
            throw new Error("SESSION_SECRET no está configurada o tiene menos de 32 caracteres (ver .env.example).");
        }
        keyPromise = crypto.subtle.importKey(
            "raw",
            encoder.encode(secret),
            { name: "HMAC", hash: "SHA-256" },
            false,
            ["sign", "verify"],
        );
    }
    return keyPromise;
}

export async function buildSessionCookie(id: string, role: string, name: string): Promise<string> {
    const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;
    const payload = toBase64Url(encoder.encode(JSON.stringify({ id, role, name, exp })));
    const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await getKey(), encoder.encode(payload)));
    return `${payload}.${toBase64Url(signature)}`;
}

/**
 * Devuelve la sesión solo si la firma es válida y no venció. Cookies con el
 * formato antiguo sin firma (`id:role:name`) se rechazan: el usuario tiene
 * que volver a iniciar sesión.
 */
export async function parseSessionCookie(value: string): Promise<SessionInfo | null> {
    const dot = value.indexOf(".");
    if (dot <= 0 || dot === value.length - 1) return null;
    const payload = value.slice(0, dot);
    const signature = value.slice(dot + 1);

    // La falta de SESSION_SECRET no se silencia: getKey() lanza fuera del try.
    const key = await getKey();
    let valid = false;
    try {
        valid = await crypto.subtle.verify("HMAC", key, fromBase64Url(signature), encoder.encode(payload));
    } catch {
        return null;
    }
    if (!valid) return null;

    try {
        const data = JSON.parse(decoder.decode(fromBase64Url(payload))) as Partial<SessionInfo & { exp: number }>;
        if (typeof data.id !== "string" || typeof data.role !== "string" || typeof data.exp !== "number") return null;
        if (data.exp < Date.now() / 1000) return null;
        return { id: data.id, role: data.role, name: typeof data.name === "string" ? data.name : "" };
    } catch {
        return null;
    }
}

// 26-nov-2026: personificación (solo ADMIN). Una segunda cookie firmada dice a
// qué profesor está viendo el ADMIN; la cookie de sesión del ADMIN no cambia.
// getSession() devuelve al profesor solo si esta cookie es válida, no venció
// y la firmó el mismo ADMIN de la sesión. El campo `kind` impide usar una
// cookie de sesión como de personificación o al revés.

export const IMPERSONATION_COOKIE_NAME = "examai_impersonate";
export const IMPERSONATION_MAX_AGE_SECONDS = 60 * 60;

export type ImpersonationInfo = { adminId: string; targetId: string };

export async function buildImpersonationCookie(adminId: string, targetId: string): Promise<string> {
    const exp = Math.floor(Date.now() / 1000) + IMPERSONATION_MAX_AGE_SECONDS;
    const payload = toBase64Url(encoder.encode(JSON.stringify({ kind: "impersonation", adminId, targetId, exp })));
    const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await getKey(), encoder.encode(payload)));
    return `${payload}.${toBase64Url(signature)}`;
}

export async function parseImpersonationCookie(value: string): Promise<ImpersonationInfo | null> {
    const dot = value.indexOf(".");
    if (dot <= 0 || dot === value.length - 1) return null;
    const payload = value.slice(0, dot);
    const key = await getKey();
    try {
        if (!(await crypto.subtle.verify("HMAC", key, fromBase64Url(value.slice(dot + 1)), encoder.encode(payload)))) return null;
        const data = JSON.parse(decoder.decode(fromBase64Url(payload))) as Record<string, unknown>;
        if (data.kind !== "impersonation" || typeof data.adminId !== "string" || typeof data.targetId !== "string") return null;
        if (typeof data.exp !== "number" || data.exp < Date.now() / 1000) return null;
        return { adminId: data.adminId, targetId: data.targetId };
    } catch {
        return null;
    }
}

/** Métodos que no cambian nada: los únicos permitidos mientras se personifica. */
export function isReadOnlyMethod(method: string): boolean {
    return method === "GET" || method === "HEAD" || method === "OPTIONS";
}
