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
