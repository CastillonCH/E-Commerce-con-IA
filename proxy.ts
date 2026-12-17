import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, canManageProducts } from "@/lib/auth";
import { verifySession } from "@/lib/session";

const ADMIN_ONLY_PATHS = [
  "/admin/dashboard",
  "/admin/proveedores",
  "/admin/personal",
  "/admin/clientes",
  "/admin/pedidos",
  "/admin/revision",
  "/admin/duplicados",
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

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
  matcher: ["/admin/:path*", "/perfil/:path*", "/checkout", "/carrito"],
};
