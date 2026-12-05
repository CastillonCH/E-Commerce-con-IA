import { NextResponse } from "next/server";
import { z } from "zod";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from "@/lib/auth";
import { exigirCambioDePassword, findUserByEmail, registrarAcceso, verifyPassword } from "@/lib/data/users-repo";
import { origenPermitido, respuestaOrigenInvalido } from "@/lib/origen";
import { LIMITES, consultarLimite, ipDelCliente, registrarIntento, reiniciarLimite, respuestaLimite } from "@/lib/rate-limit";

// Deliberadamente SIN campo `role`: Zod descarta cualquier `role` que venga
// en el body (comportamiento por defecto al no declarar la clave), así que
// el rol SIEMPRE sale de usersRepo, nunca de lo que el cliente envíe. Ver
// route.test.ts para la prueba que fija este comportamiento.
const staffLoginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(200),
});

// Contraseña de las cuentas de demostración que trae db/novastore_postgresql.sql.
// Es pública (está en el repositorio): en producción, quien entre con ella
// queda obligado a cambiarla antes de usar el panel.
const PASSWORD_DEMO = "NovaStore2026!";

export async function POST(request: Request) {
  if (!origenPermitido(request)) return respuestaOrigenInvalido();

  const body = await request.json().catch(() => null);
  const parsed = staffLoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ detail: "Datos inválidos" }, { status: 400 });
  }

  const claveCorreo = `staff:correo:${parsed.data.email.toLowerCase()}`;
  const claveIp = `staff:ip:${ipDelCliente(request)}`;
  for (const [clave, limite] of [[claveCorreo, LIMITES.loginPorCorreo], [claveIp, LIMITES.loginPorIp]] as const) {
    const estado = consultarLimite(clave, limite.maximo, limite.ventanaMs);
    if (!estado.permitido) return respuestaLimite(estado.reintentarEn);
  }

  const user = await findUserByEmail(parsed.data.email);
  const genericError = () => {
    registrarIntento(claveCorreo);
    registrarIntento(claveIp);
    return NextResponse.json({ detail: "Email o contraseña incorrectos" }, { status: 401 });
  };

  if (!user || user.role === "CLIENT") return genericError();
  if (!(await verifyPassword(user, parsed.data.password))) return genericError();
  reiniciarLimite(claveCorreo);

  // Cuenta desactivada por un administrador: recién con la contraseña
  // correcta se dice por qué no entra.
  if (!user.activo) {
    return NextResponse.json(
      { detail: "Esta cuenta está desactivada. Contacta al administrador de NovaStore." },
      { status: 403 },
    );
  }

  let debeCambiarPassword = user.debeCambiarPassword;
  // PERMITIR_PASSWORD_DEMO=1 solo lo usan las pruebas E2E (playwright.config.ts),
  // que corren la tienda en modo producción con las cuentas de demostración.
  if (
    process.env.NODE_ENV === "production" &&
    process.env.PERMITIR_PASSWORD_DEMO !== "1" &&
    parsed.data.password === PASSWORD_DEMO
  ) {
    await exigirCambioDePassword(user.id);
    debeCambiarPassword = true;
  }

  await registrarAcceso(user.id);

  const token = await createSessionToken({
    role: user.role,
    name: user.nombre,
    email: user.email,
    provider: "credentials",
  });

  // debeCambiarPassword: la cuenta tiene una contraseña temporal (la creó o
  // restableció un administrador) y debe cambiarla antes de seguir.
  const response = NextResponse.json({
    success: true,
    role: user.role,
    debeCambiarPassword,
  });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(user.role));
  return response;
}
