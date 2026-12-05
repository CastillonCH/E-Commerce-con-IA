import { createHmac, randomBytes } from "crypto";

/**
 * Códigos de un solo uso basados en el tiempo (TOTP, RFC 6238), los mismos
 * que generan Google Authenticator, Microsoft Authenticator o Authy:
 * 6 dígitos que cambian cada 30 segundos, calculados con HMAC-SHA1 a partir
 * de un secreto compartido. Implementado sin dependencias externas.
 */
export const PERIODO_SEGUNDOS = 30;
export const DIGITOS = 6;
const ALFABETO_BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function codificarBase32(bytes: Uint8Array): string {
  let bits = 0;
  let valor = 0;
  let salida = "";
  for (const byte of bytes) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      salida += ALFABETO_BASE32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) salida += ALFABETO_BASE32[(valor << (5 - bits)) & 31];
  return salida;
}

export function decodificarBase32(texto: string): Buffer {
  const limpio = texto.toUpperCase().replace(/=+$/, "").replace(/\s/g, "");
  let bits = 0;
  let valor = 0;
  const salida: number[] = [];
  for (const caracter of limpio) {
    const indice = ALFABETO_BASE32.indexOf(caracter);
    if (indice === -1) throw new Error("Secreto base32 inválido");
    valor = (valor << 5) | indice;
    bits += 5;
    if (bits >= 8) {
      salida.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(salida);
}

/** Secreto nuevo de 160 bits (lo recomendado por el RFC 4226), en base32. */
export function generarSecretoTotp(): string {
  return codificarBase32(randomBytes(20));
}

/** HOTP (RFC 4226): código para un contador dado. */
export function codigoHotp(secreto: Buffer, contador: number): string {
  const mensaje = Buffer.alloc(8);
  mensaje.writeBigUInt64BE(BigInt(contador));
  const hmac = createHmac("sha1", secreto).update(mensaje).digest();
  const desplazamiento = hmac[hmac.length - 1] & 0x0f;
  const binario =
    ((hmac[desplazamiento] & 0x7f) << 24) |
    (hmac[desplazamiento + 1] << 16) |
    (hmac[desplazamiento + 2] << 8) |
    hmac[desplazamiento + 3];
  return String(binario % 10 ** DIGITOS).padStart(DIGITOS, "0");
}

export function pasoActual(ahoraMs = Date.now()): number {
  return Math.floor(ahoraMs / 1000 / PERIODO_SEGUNDOS);
}

export function codigoTotp(secretoBase32: string, ahoraMs = Date.now()): string {
  return codigoHotp(decodificarBase32(secretoBase32), pasoActual(ahoraMs));
}

/**
 * Verifica un código aceptando ±1 intervalo (30 s) por desfase de reloj.
 * Devuelve el paso que coincidió (para impedir que se reutilice) o null.
 * `ultimoPaso`: el último paso ya usado; uno igual o anterior se rechaza.
 */
export function verificarTotp(
  secretoBase32: string,
  codigo: string,
  ultimoPaso: number | null,
  ahoraMs = Date.now(),
): number | null {
  const limpio = codigo.replace(/\s/g, "");
  if (!/^\d{6}$/.test(limpio)) return null;
  const secreto = decodificarBase32(secretoBase32);
  const actual = pasoActual(ahoraMs);
  for (const paso of [actual - 1, actual, actual + 1]) {
    if (ultimoPaso !== null && paso <= ultimoPaso) continue;
    if (igualEnTiempoConstante(codigoHotp(secreto, paso), limpio)) return paso;
  }
  return null;
}

function igualEnTiempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diferencia = 0;
  for (let i = 0; i < a.length; i++) diferencia |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferencia === 0;
}

/** URI que leen las apps de autenticación (se muestra como código QR). */
export function uriOtpauth(secretoBase32: string, email: string, emisor = "NovaStore"): string {
  const etiqueta = encodeURIComponent(`${emisor}:${email}`);
  const parametros = new URLSearchParams({
    secret: secretoBase32,
    issuer: emisor,
    algorithm: "SHA1",
    digits: String(DIGITOS),
    period: String(PERIODO_SEGUNDOS),
  });
  return `otpauth://totp/${etiqueta}?${parametros.toString()}`;
}

/** 8 códigos de respaldo de un solo uso, formato XXXX-XXXX. */
export function generarCodigosRespaldo(cantidad = 8): string[] {
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: cantidad }, () => {
    const bytes = randomBytes(8);
    const texto = Array.from(bytes, (b) => alfabeto[b % alfabeto.length]).join("");
    return `${texto.slice(0, 4)}-${texto.slice(4)}`;
  });
}

export function normalizarCodigoRespaldo(codigo: string): string {
  return codigo.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
