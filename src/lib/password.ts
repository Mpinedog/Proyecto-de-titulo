import { randomBytes, scryptSync, timingSafeEqual } from "crypto";

// 21-sep-2026: hashing de contraseñas con scrypt — módulo nativo de Node
// (crypto), sin ninguna dependencia nueva de npm. Se eligió deliberadamente
// en vez de bcrypt/bcryptjs para no arriesgarse a repetir el problema que
// tuvimos hoy mismo con node_modules corrompiéndose (el antivirus del
// equipo borraba en segundo plano paquetes recién instalados) — scrypt ya
// viene con Node, cero instalación.
//
// Formato de almacenamiento en User.password: "scrypt:<saltHex>:<hashHex>".
// Las cuentas creadas antes de este cambio siguen con la contraseña en
// texto plano tal cual estaba — login/route.ts las migra automáticamente
// a este formato la primera vez que inician sesión con éxito (ver
// verifyPassword ahí), así que no hace falta tocar la base de datos a mano
// ni pedirle su contraseña actual a nadie.

const SCRYPT_KEYLEN = 64;
const HASH_PREFIX = "scrypt";

export function hashPassword(plain: string): string {
    const salt = randomBytes(16).toString("hex");
    const hash = scryptSync(plain, salt, SCRYPT_KEYLEN).toString("hex");
    return `${HASH_PREFIX}:${salt}:${hash}`;
}

// true si `stored` tiene el formato de hash de arriba, false si es una
// contraseña en texto plano heredada de antes del 21-sep-2026.
export function isHashedPassword(stored: string): boolean {
    const parts = stored.split(":");
    return parts.length === 3 && parts[0] === HASH_PREFIX && parts[1].length > 0 && parts[2].length > 0;
}

// Solo compara contra un hash ya en el formato de arriba — para contraseñas
// en texto plano heredadas, comparar directo (ver login/route.ts).
export function verifyHashedPassword(plain: string, stored: string): boolean {
    const [, salt, hashHex] = stored.split(":");
    if (!salt || !hashHex) return false;
    const candidate = scryptSync(plain, salt, SCRYPT_KEYLEN);
    let expected: Buffer;
    try {
        expected = Buffer.from(hashHex, "hex");
    } catch {
        return false;
    }
    if (candidate.length !== expected.length) return false;
    return timingSafeEqual(candidate, expected);
}
