import { describe, expect, it } from "vitest";
import {
    INVITATION_TTL_DAYS,
    hashInviteToken,
    invitationLink,
    invitationStatus,
    isInvitableRole,
    isWellFormedToken,
    newInviteToken,
} from "./invitations";

const NOW = Date.UTC(2026, 9, 11, 20, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

describe("newInviteToken", () => {
    it("genera un token bien formado, distinto cada vez, con su hash", () => {
        const a = newInviteToken(NOW);
        const b = newInviteToken(NOW);
        expect(a.token).not.toBe(b.token);
        expect(isWellFormedToken(a.token)).toBe(true);
        expect(a.tokenHash).toBe(hashInviteToken(a.token));
        expect(a.tokenHash).toMatch(/^[0-9a-f]{64}$/);
        expect(a.tokenHash).not.toContain(a.token);
    });

    it(`vence a los ${INVITATION_TTL_DAYS} días`, () => {
        expect(newInviteToken(NOW).expiresAt.getTime()).toBe(NOW + INVITATION_TTL_DAYS * DAY);
    });
});

describe("isWellFormedToken", () => {
    it("rechaza tokens cortos o con caracteres raros", () => {
        expect(isWellFormedToken("abc")).toBe(false);
        expect(isWellFormedToken("../../etc/passwd".padEnd(43, "a"))).toBe(false);
        expect(isWellFormedToken("a".repeat(43))).toBe(true);
    });
});

describe("invitationStatus", () => {
    const base = { acceptedAt: null, revokedAt: null, expiresAt: new Date(NOW + DAY) };

    it("pendiente mientras no se usa, no se anula y no vence", () => {
        expect(invitationStatus(base, NOW)).toBe("pending");
    });

    it("aceptada gana sobre todo lo demás", () => {
        expect(invitationStatus({ ...base, acceptedAt: new Date(NOW), revokedAt: new Date(NOW), expiresAt: new Date(NOW - DAY) }, NOW)).toBe("accepted");
    });

    it("anulada y vencida", () => {
        expect(invitationStatus({ ...base, revokedAt: new Date(NOW) }, NOW)).toBe("revoked");
        expect(invitationStatus({ ...base, expiresAt: new Date(NOW) }, NOW)).toBe("expired");
    });
});

describe("roles e link", () => {
    it("solo se invita a profesores y administradores", () => {
        expect(isInvitableRole("PROFESSOR")).toBe(true);
        expect(isInvitableRole("ADMIN")).toBe(true);
        expect(isInvitableRole("STUDENT")).toBe(false);
        expect(isInvitableRole(undefined)).toBe(false);
    });

    it("arma el link sin dobles barras", () => {
        expect(invitationLink("https://app.cl/", "tok")).toBe("https://app.cl/invitacion/tok");
    });
});
