import { NextResponse } from "next/server";
import { createHash, randomBytes, randomUUID } from "crypto";
import { safeRedirect } from "@/lib/safe-redirect";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const CSRF_COOKIE = "google_oauth_csrf";
// PKCE (RFC 7636): aunque alguien intercepte el `code` de Google, sin este
// verificador (que solo vive en una cookie httpOnly) no puede canjearlo.
export const PKCE_COOKIE = "google_oauth_pkce";

export function opcionesCookieOAuth() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/google",
    maxAge: 600,
  };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const from = safeRedirect(url.searchParams.get("from"));
  const clientId = process.env.GOOGLE_CLIENT_ID;

  if (!clientId) {
    const loginUrl = new URL("/login", url.origin);
    loginUrl.searchParams.set("error", "google_not_configured");
    return NextResponse.redirect(loginUrl);
  }

  const csrf = randomUUID();
  const state = Buffer.from(JSON.stringify({ csrf, from })).toString("base64url");
  const verificador = randomBytes(32).toString("base64url");
  const desafio = createHash("sha256").update(verificador).digest("base64url");

  const authUrl = new URL(GOOGLE_AUTH_URL);
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", `${url.origin}/api/auth/google/callback`);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", desafio);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("prompt", "select_account");

  const response = NextResponse.redirect(authUrl);
  response.cookies.set(CSRF_COOKIE, csrf, opcionesCookieOAuth());
  response.cookies.set(PKCE_COOKIE, verificador, opcionesCookieOAuth());
  return response;
}
