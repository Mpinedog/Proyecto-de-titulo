import { createHash, randomBytes } from "crypto";

// 11-oct-2026: invitaciones. La app solo es accesible para cuentas que el ADMIN
// invita: no hay registro público. El ADMIN crea la invitación en
// /admin/usuarios, copia el link y se lo manda a la persona; quien lo abre
// elige su contraseña en /invitacion/<token> y queda con la cuenta creada.
//
// - El token va en el link y es aleatorio (32 bytes). En la base se guarda
//   solo su hash SHA-256, así que leer la tabla no basta para usar una
//   invitación; por lo mismo, el link se muestra una sola vez (al crearla o al
//   regenerarla).
// - Una invitación sirve una vez y vence a los INVITATION_TTL_DAYS días.
// - Solo se invita a profesores y administradores: los alumnos no tienen acceso
//   a la app (decisión del 11-oct-2026), existen solo como registros de notas.

export const INVITATION_TTL_DAYS = 7;
export const INVITABLE_ROLES = ["PROFESSOR", "ADMIN"] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export function isInvitableRole(role: unknown): role is InvitableRole {
    return typeof role === "string" && (INVITABLE_ROLES as readonly string[]).includes(role);
}

export function hashInviteToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
}

/** Token nuevo para el link, con su hash para guardar y su fecha de vencimiento. */
export function newInviteToken(now = Date.now()): { token: string; tokenHash: string; expiresAt: Date } {
    const token = randomBytes(32).toString("base64url");
    return {
        token,
        tokenHash: hashInviteToken(token),
        expiresAt: new Date(now + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000),
    };
}

/** Forma válida de un token (evita consultar la base con basura). */
export function isWellFormedToken(token: string): boolean {
    return /^[A-Za-z0-9_-]{40,64}$/.test(token);
}

export function invitationStatus(
    inv: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
    now = Date.now(),
): InvitationStatus {
    if (inv.acceptedAt) return "accepted";
    if (inv.revokedAt) return "revoked";
    if (inv.expiresAt.getTime() <= now) return "expired";
    return "pending";
}

/** Mensaje para quien abre un link que ya no sirve. */
export function unusableInvitationMessage(status: Exclude<InvitationStatus, "pending">): string {
    switch (status) {
        case "accepted":
            return "Esta invitación ya se usó. Si la cuenta es tuya, inicia sesión.";
        case "revoked":
            return "Esta invitación fue anulada. Pide una nueva al administrador.";
        case "expired":
            return "Esta invitación venció. Pide una nueva al administrador.";
    }
}

export function invitationLink(origin: string, token: string): string {
    return `${origin.replace(/\/+$/, "")}/invitacion/${token}`;
}
