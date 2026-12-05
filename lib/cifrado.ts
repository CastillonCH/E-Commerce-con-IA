import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "crypto";
import { getServerEnv } from "@/lib/env.server";

/**
 * Cifrado simétrico AES-256-GCM para datos sensibles guardados en la base
 * (el secreto del doble factor). La clave se deriva de AUTH_SECRET con
 * HKDF, así que un volcado de la base por sí solo no basta para generar
 * códigos. Ojo: si se cambia AUTH_SECRET, el personal tendrá que volver a
 * configurar su doble factor.
 */
function clave(proposito: string): Buffer {
  const { AUTH_SECRET } = getServerEnv();
  return Buffer.from(hkdfSync("sha256", AUTH_SECRET, "novastore", proposito, 32));
}

export function cifrar(texto: string, proposito = "totp"): string {
  const iv = randomBytes(12);
  const cifrador = createCipheriv("aes-256-gcm", clave(proposito), iv);
  const datos = Buffer.concat([cifrador.update(texto, "utf8"), cifrador.final()]);
  const etiqueta = cifrador.getAuthTag();
  return ["v1", iv.toString("base64url"), etiqueta.toString("base64url"), datos.toString("base64url")].join(":");
}

export function descifrar(paquete: string, proposito = "totp"): string {
  const [version, iv, etiqueta, datos] = paquete.split(":");
  if (version !== "v1" || !iv || !etiqueta || !datos) throw new Error("Formato cifrado desconocido");
  const descifrador = createDecipheriv("aes-256-gcm", clave(proposito), Buffer.from(iv, "base64url"));
  descifrador.setAuthTag(Buffer.from(etiqueta, "base64url"));
  return Buffer.concat([descifrador.update(Buffer.from(datos, "base64url")), descifrador.final()]).toString("utf8");
}

/** Resumen SHA-256 (para códigos de respaldo de alta entropía). */
export function resumen(texto: string): string {
  return createHash("sha256").update(texto).digest("hex");
}
