import "server-only";
import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import type { UserRole } from "@/types";
import { getServerEnv } from "@/lib/env.server";

const ALGORITHM = "HS256";
const VALID_ROLES: UserRole[] = ["ADMIN", "CATALOGO", "CLIENT"];

const HORAS_SESION: Record<UserRole, number> = { ADMIN: 2, CATALOGO: 2, CLIENT: 8 };

export function sessionMaxAgeSeconds(role: UserRole): number {
  return HORAS_SESION[role] * 60 * 60;
}

export interface SessionPayload {
  role: UserRole;
  name: string;
  email: string;
  provider: "credentials" | "google";
}

function getSecretKey(): Uint8Array {
  const { AUTH_SECRET } = getServerEnv();
  return new TextEncoder().encode(AUTH_SECRET);
}

function isSessionPayload(
  payload: JWTPayload,
): payload is JWTPayload & SessionPayload {
  return (
    typeof payload.role === "string" &&
    VALID_ROLES.includes(payload.role as UserRole) &&
    typeof payload.name === "string" &&
    typeof payload.email === "string" &&
    (payload.provider === "google" || payload.provider === "credentials")
  );
}

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: ALGORITHM })
    .setIssuedAt()
    .setExpirationTime(`${HORAS_SESION[payload.role]}h`)
    .sign(getSecretKey());
}

export async function verifySession(
  token: string | undefined,
): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: [ALGORITHM],
    });
    if (!isSessionPayload(payload)) return null;
    return {
      role: payload.role,
      name: payload.name,
      email: payload.email,
      provider: payload.provider,
    };
  } catch {
    return null;
  }
}
