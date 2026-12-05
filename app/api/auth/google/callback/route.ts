import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { timingSafeEqual } from "crypto";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from "@/lib/auth";
import { CSRF_COOKIE, PKCE_COOKIE } from "@/app/api/auth/google/route";
import { safeRedirect } from "@/lib/safe-redirect";
import { origenDePeticion, registrarEvento } from "@/lib/auditoria";
import { GoogleVinculoError, registrarAcceso, upsertGoogleUser } from "@/lib/data/users-repo";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";

interface GoogleTokenResponse {
  access_token: string;
}

interface GoogleProfile {
  sub: string;
  email: string;
  email_verified: boolean;
  name: string;
}

function iguales(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function redirectWithError(origin: string, error = "google_failed") {
  const loginUrl = new URL("/login", origin);
  loginUrl.searchParams.set("error", error);
  const response = NextResponse.redirect(loginUrl);
  response.cookies.delete({ name: CSRF_COOKIE, path: "/api/auth/google" });
  response.cookies.delete({ name: PKCE_COOKIE, path: "/api/auth/google" });
  return response;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || code.length > 2048 || state.length > 2048) return redirectWithError(url.origin);

  let from = "/";
  let csrf = "";
  try {
    const decoded = JSON.parse(Buffer.from(state, "base64url").toString());
    from = safeRedirect(typeof decoded.from === "string" ? decoded.from : "/");
    csrf = typeof decoded.csrf === "string" ? decoded.csrf : "";
  } catch {
    return redirectWithError(url.origin);
  }

  const store = await cookies();
  const expectedCsrf = store.get(CSRF_COOKIE)?.value;
  const verificador = store.get(PKCE_COOKIE)?.value;
  if (!csrf || !expectedCsrf || !iguales(csrf, expectedCsrf) || !verificador) {
    return redirectWithError(url.origin);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return redirectWithError(url.origin);

  let profile: GoogleProfile;
  try {
    const tokenResponse = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: `${url.origin}/api/auth/google/callback`,
        grant_type: "authorization_code",
        code_verifier: verificador,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!tokenResponse.ok) return redirectWithError(url.origin);
    const tokenData = (await tokenResponse.json()) as GoogleTokenResponse;

    const profileResponse = await fetch(USERINFO_URL, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!profileResponse.ok) return redirectWithError(url.origin);
    profile = (await profileResponse.json()) as GoogleProfile;
  } catch {
    return redirectWithError(url.origin);
  }

  if (!profile.email_verified || typeof profile.sub !== "string" || typeof profile.email !== "string") {
    return redirectWithError(url.origin);
  }

  let user;
  try {
    user = await upsertGoogleUser({
      sub: profile.sub,
      email: profile.email,
      name: profile.name || profile.email.split("@")[0],
    });
  } catch (error) {
    if (error instanceof GoogleVinculoError) return redirectWithError(url.origin, "google_otra_cuenta");
    throw error;
  }

  // "Continuar con Google" es solo para clientes: si ese correo es de una
  // cuenta del personal, no se le da sesión de personal por aquí
  // (antes sí, con solo coincidir el correo). Tiene que usar /admin/login.
  if (user.role !== "CLIENT") return redirectWithError(url.origin, "staff_account");
  if (!user.activo) return redirectWithError(url.origin, "account_disabled");

  await registrarAcceso(user.id);
  await registrarEvento({
    tipo: "login", resultado: "exito", portal: "tienda", email: user.email, usuarioId: user.id,
    ...origenDePeticion(request), detalle: { proveedor: "google", vinculada: user.vinculadaAhora },
  });

  const token = await createSessionToken({
    role: user.role,
    name: user.nombre,
    email: user.email,
    provider: "google",
  });

  // Si la cuenta tenía contraseña y ahora quedó vinculada a Google, se le
  // avisa en su perfil (la contraseña anterior dejó de funcionar).
  const destino = new URL(user.vinculadaAhora ? "/perfil?aviso=google_vinculado" : from, url.origin);
  const response = NextResponse.redirect(destino);
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(user.role));
  response.cookies.delete({ name: CSRF_COOKIE, path: "/api/auth/google" });
  response.cookies.delete({ name: PKCE_COOKIE, path: "/api/auth/google" });
  return response;
}
