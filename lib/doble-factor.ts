import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { getServerEnv } from "@/lib/env.server";

/**
 * Entre el paso 1 (contraseña correcta) y el paso 2 (código del doble
 * factor) NO se da sesión: solo un token de 5 minutos que sirve únicamente
 * para enviar el código. Lleva otra audiencia, así que verifySession nunca
 * lo acepta como sesión.
 */
export const COOKIE_PRE_2FA = "pre_2fa";
const AUDIENCIA = "novastore-2fa";
const MINUTOS = 5;

function clave(): Uint8Array {
  return new TextEncoder().encode(getServerEnv().AUTH_SECRET);
}

export async function crearTokenPre2fa(usuarioId: string, email: string): Promise<string> {
  return new SignJWT({ uid: usuarioId, email })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(AUDIENCIA)
    .setIssuedAt()
    .setExpirationTime(`${MINUTOS}m`)
    .sign(clave());
}

export async function verificarTokenPre2fa(token: string | undefined): Promise<{ usuarioId: string; email: string } | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, clave(), { algorithms: ["HS256"], audience: AUDIENCIA });
    if (typeof payload.uid !== "string" || typeof payload.email !== "string") return null;
    return { usuarioId: payload.uid, email: payload.email };
  } catch {
    return null;
  }
}

export function opcionesCookiePre2fa() {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth",
    maxAge: MINUTOS * 60,
  };
}
