import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, canManageProducts } from "@/lib/auth";
import { verifySession } from "@/lib/session";
import { accesoAlPanel } from "@/lib/red";

const ADMIN_ONLY_PATHS = [
  "/admin/dashboard",
  "/admin/proveedores",
  "/admin/personal",
  "/admin/clientes",
  "/admin/pedidos",
  "/admin/revision",
  "/admin/duplicados",
  "/admin/reclamaciones",
  "/admin/auditoria",
];

/**
 * Comprobación OPTIMISTA: solo decide si deja pasar la request o redirige
 * al login, a partir de la cookie de sesión. No es la última palabra —
 * cada Server Component/Action/route handler que lee o muta datos vuelve a
 * comprobar el rol por su cuenta (defensa en profundidad), y eventualmente
 * lo hará también el backend real. proxy.ts no puede, por sí solo,
 * garantizar autorización: solo evita que una request sin sesión llegue a
 * renderizar una página protegida.
 */
// Rutas del panel y de su login: en producción solo se sirven desde la red
// permitida (empresa o VPN) y/o desde el subdominio del panel. Ver
// ADMIN_IPS_PERMITIDAS y ADMIN_HOST en .env.example y lib/red.ts.
const RUTAS_PANEL = ["/admin", "/api/admin", "/api/auth/staff-login", "/api/auth/staff-2fa"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (RUTAS_PANEL.some((ruta) => pathname === ruta || pathname.startsWith(`${ruta}/`))) {
    const acceso = accesoAlPanel(request.headers, request.headers.get("host"));
    if (!acceso.permitido) {
      console.warn(`[panel] acceso denegado por ${acceso.motivo} desde ${acceso.ip} a ${pathname}`);
      // 404 y no 403: fuera de la red ni siquiera se confirma que el panel existe.
      return new NextResponse("Not Found", { status: 404 });
    }
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.next();
  }

  if (pathname === "/admin/login") {
    return NextResponse.next();
  }

  const session = await verifySession(
    request.cookies.get(SESSION_COOKIE)?.value,
  );

  if (pathname.startsWith("/admin")) {
    if (!canManageProducts(session?.role ?? null)) {
      const loginUrl = new URL("/admin/login", request.url);
      loginUrl.searchParams.set("from", pathname);
      return NextResponse.redirect(loginUrl);
    }

    const requiresAdmin = ADMIN_ONLY_PATHS.some((path) =>
      pathname.startsWith(path),
    );
    if (requiresAdmin && session?.role !== "ADMIN") {
      return NextResponse.redirect(new URL("/admin/productos", request.url));
    }

    return NextResponse.next();
  }

  if (!session) {
    const loginUrl = new URL("/login", request.url);
    // Con la query: así /checkout?producto=1&cantidad=2 vuelve a esa compra.
    loginUrl.searchParams.set("from", pathname + request.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/api/admin/:path*",
    "/api/auth/staff-login",
    "/api/auth/staff-2fa",
    "/perfil/:path*",
    "/checkout",
    "/carrito",
  ],
};
