import { NextResponse } from "next/server";

/**
 * Protección CSRF para las rutas POST que no son Server Actions (Next ya
 * verifica el origen de las Server Actions por su cuenta).
 *
 * Un navegador siempre envía la cabecera Origin en un POST. Si viene de
 * otro sitio, se rechaza: así otra página no puede, por ejemplo, iniciar
 * sesión a la víctima en una cuenta del atacante (login CSRF) ni cerrarle
 * la sesión. Sin Origin (curl, pruebas de servidor) no hay navegador que
 * engañar, así que se permite.
 */
export function origenPermitido(request: Request): boolean {
  const origen = request.headers.get("origin");
  if (!origen) return true;
  try {
    const propio = new URL(request.url);
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? propio.host;
    const permitidos = new Set([propio.origin, `${propio.protocol}//${host}`]);
    if (process.env.NEXT_PUBLIC_SITE_URL) permitidos.add(new URL(process.env.NEXT_PUBLIC_SITE_URL).origin);
    return permitidos.has(new URL(origen).origin);
  } catch {
    return false;
  }
}

export function respuestaOrigenInvalido() {
  return NextResponse.json({ detail: "Origen no permitido." }, { status: 403 });
}
