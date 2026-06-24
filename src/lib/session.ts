export type SessionInfo = { id: string; role: string; name: string };

export function parseSessionCookie(value: string): SessionInfo | null {
    const firstColon = value.indexOf(":");
    if (firstColon === -1) return null;
    const id = value.slice(0, firstColon);
    const rest = value.slice(firstColon + 1);
    const secondColon = rest.indexOf(":");
    if (secondColon === -1) return null;
    const role = rest.slice(0, secondColon);
    const encodedName = rest.slice(secondColon + 1);
    if (!id || !role) return null;
    try {
        return { id, role, name: decodeURIComponent(encodedName) };
    } catch {
        return null;
    }
}

export function buildSessionCookie(id: string, role: string, name: string): string {
    return `${id}:${role}:${encodeURIComponent(name)}`;
}
