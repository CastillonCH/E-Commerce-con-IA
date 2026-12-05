import { NextResponse } from "next/server";
import { z } from "zod";
import { SESSION_COOKIE, createSessionToken, exigir2faPersonal, sessionCookieOptions } from "@/lib/auth";
import { origenDePeticion, registrarEvento } from "@/lib/auditoria";
import { captchaRequerido, verificarSolucion } from "@/lib/captcha";
import { COOKIE_PRE_2FA, crearTokenPre2fa, opcionesCookiePre2fa } from "@/lib/doble-factor";
import { exigirCambioDePassword, findUserByEmail, registrarAcceso, verifyPassword } from "@/lib/data/users-repo";
import { origenPermitido, respuestaOrigenInvalido } from "@/lib/origen";
import { LIMITES, consultarLimite, registrarIntento, reiniciarLimite, respuestaLimite } from "@/lib/rate-limit";

// Deliberadamente SIN campo `role`: Zod descarta cualquier `role` que venga
// en el body (comportamiento por defecto al no declarar la clave), así que
// el rol SIEMPRE sale de usersRepo, nunca de lo que el cliente envíe. Ver
// route.test.ts para la prueba que fija este comportamiento.
const staffLoginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(200),
  captcha: z.unknown().optional(),
});

// Contraseña de las cuentas de demostración que trae db/novastore_postgresql.sql.
// Es pública (está en el repositorio): en producción, quien entre con ella
// queda obligado a cambiarla antes de usar el panel.
const PASSWORD_DEMO = "NovaStore2026!";

/**
 * Login del personal, paso 1 (contraseña).
 * - Tras 3 fallos (por correo o por IP) exige CAPTCHA; tras 5, bloquea 15 min.
 * - Si la cuenta tiene doble factor, NO da sesión: entrega un token de 5 min
 *   para el paso 2 (/api/auth/staff-2fa).
 * - Todo intento queda en el registro de auditoría.
 */
export async function POST(request: Request) {
  if (!origenPermitido(request)) return respuestaOrigenInvalido();
  const { ip, userAgent } = origenDePeticion(request);

  const body = await request.json().catch(() => null);
  const parsed = staffLoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ detail: "Datos inválidos" }, { status: 400 });
  }
  const email = parsed.data.email.toLowerCase();
  const evento = { portal: "panel" as const, email, ip, userAgent };

  const claveCorreo = `staff:correo:${email}`;
  const claveIp = `staff:ip:${ip}`;
  for (const [clave, limite] of [[claveCorreo, LIMITES.loginPorCorreo], [claveIp, LIMITES.loginPorIp]] as const) {
    const estado = consultarLimite(clave, limite.maximo, limite.ventanaMs);
    if (!estado.permitido) {
      await registrarEvento({ ...evento, tipo: "login_bloqueado", resultado: "bloqueo", detalle: { por: clave.includes(":ip:") ? "ip" : "correo" } });
      return respuestaLimite(estado.reintentarEn);
    }
  }

  if (captchaRequerido([claveCorreo, claveIp]) && !verificarSolucion(parsed.data.captcha)) {
    await registrarEvento({ ...evento, tipo: "captcha", resultado: "fallo" });
    return NextResponse.json(
      { detail: "Completa la verificación «No soy un robot» para continuar.", requiereCaptcha: true },
      { status: 400 },
    );
  }

  const user = await findUserByEmail(email);
  const genericError = async () => {
    registrarIntento(claveCorreo);
    registrarIntento(claveIp);
    await registrarEvento({ ...evento, usuarioId: user?.id, tipo: "login", resultado: "fallo", detalle: { motivo: "credenciales" } });
    return NextResponse.json(
      { detail: "Email o contraseña incorrectos", requiereCaptcha: captchaRequerido([claveCorreo, claveIp]) },
      { status: 401 },
    );
  };

  if (!user || user.role === "CLIENT") return genericError();
  if (!(await verifyPassword(user, parsed.data.password))) return genericError();
  reiniciarLimite(claveCorreo);

  // Cuenta desactivada por un administrador: recién con la contraseña
  // correcta se dice por qué no entra.
  if (!user.activo) {
    await registrarEvento({ ...evento, usuarioId: user.id, tipo: "login", resultado: "fallo", detalle: { motivo: "cuenta_desactivada" } });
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

  // Paso 2: la cuenta tiene doble factor → todavía no hay sesión.
  if (user.totpActivado) {
    await registrarEvento({ ...evento, usuarioId: user.id, tipo: "login", resultado: "info", detalle: { paso: "contraseña correcta, falta el código" } });
    const response = NextResponse.json({ requiere2fa: true });
    response.cookies.set(COOKIE_PRE_2FA, await crearTokenPre2fa(user.id, user.email), opcionesCookiePre2fa());
    return response;
  }

  await registrarAcceso(user.id);
  await registrarEvento({ ...evento, usuarioId: user.id, tipo: "login", resultado: "exito", detalle: { dobleFactor: false } });

  const token = await createSessionToken({
    role: user.role,
    name: user.nombre,
    email: user.email,
    provider: "credentials",
  });

  // debeCambiarPassword: la cuenta tiene una contraseña temporal (la creó o
  // restableció un administrador) y debe cambiarla antes de seguir.
  // debeConfigurar2fa: el doble factor es obligatorio y todavía no lo tiene.
  const response = NextResponse.json({
    success: true,
    role: user.role,
    debeCambiarPassword,
    debeConfigurar2fa: exigir2faPersonal(),
  });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(user.role));
  return response;
}
