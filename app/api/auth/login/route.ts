import { NextResponse } from "next/server";
import { z } from "zod";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from "@/lib/auth";
import { findUserByEmail, registrarAcceso, verifyPassword } from "@/lib/data/users-repo";
import { origenPermitido, respuestaOrigenInvalido } from "@/lib/origen";
import { origenDePeticion, registrarEvento } from "@/lib/auditoria";
import { captchaRequerido, verificarSolucion } from "@/lib/captcha";
import { LIMITES, consultarLimite, registrarIntento, reiniciarLimite, respuestaLimite } from "@/lib/rate-limit";

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  // Tope de 200: bcrypt solo usa 72 bytes y una contraseña enorme solo
  // serviría para gastar CPU del servidor.
  password: z.string().min(1).max(200),
  captcha: z.unknown().optional(),
});

// Login de la tienda: SOLO clientes. El personal (ADMIN/CATALOGO) entra por
// /admin/login (api/auth/staff-login), con su sesión más corta. Así cada
// puerta deja pasar únicamente a quien le corresponde, en los dos sentidos.
export async function POST(request: Request) {
  if (!origenPermitido(request)) return respuestaOrigenInvalido();

  const body = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ detail: "Datos inválidos" }, { status: 400 });
  }

  // Fuerza bruta: se cuentan solo los intentos FALLIDOS, por correo y por IP.
  // Tras 3 se pide CAPTCHA; tras 5 (por correo) se bloquea 15 minutos.
  const { ip, userAgent } = origenDePeticion(request);
  const email = parsed.data.email.toLowerCase();
  const evento = { portal: "tienda" as const, email, ip, userAgent };
  const claveCorreo = `login:correo:${email}`;
  const claveIp = `login:ip:${ip}`;
  for (const [clave, limite] of [[claveCorreo, LIMITES.loginPorCorreo], [claveIp, LIMITES.loginPorIp]] as const) {
    const estado = consultarLimite(clave, limite.maximo, limite.ventanaMs);
    if (!estado.permitido) {
      await registrarEvento({ ...evento, tipo: "login_bloqueado", resultado: "bloqueo" });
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
    await registrarEvento({ ...evento, usuarioId: user?.id, tipo: "login", resultado: "fallo" });
    return NextResponse.json(
      { detail: "Email o contraseña incorrectos", requiereCaptcha: captchaRequerido([claveCorreo, claveIp]) },
      { status: 401 },
    );
  };
  if (!user) return genericError();
  if (!(await verifyPassword(user, parsed.data.password))) return genericError();
  reiniciarLimite(claveCorreo);

  // Recién con la contraseña correcta se dice que es una cuenta del
  // personal: antes de eso cualquiera podría usarlo para averiguar qué
  // correos son de administradores.
  if (user.role !== "CLIENT") {
    return NextResponse.json(
      {
        detail: "Esta cuenta es del personal de NovaStore. Ingresa por el acceso interno.",
        staff: true,
      },
      { status: 403 },
    );
  }

  // Cuenta desactivada por un administrador: recién con la contraseña
  // correcta se dice por qué no entra.
  if (!user.activo) {
    return NextResponse.json(
      { detail: "Esta cuenta está desactivada. Contacta al administrador de NovaStore." },
      { status: 403 },
    );
  }

  await registrarAcceso(user.id);
  await registrarEvento({ ...evento, usuarioId: user.id, tipo: "login", resultado: "exito" });

  const token = await createSessionToken({
    role: user.role,
    name: user.nombre,
    email: user.email,
    provider: "credentials",
  });

  const response = NextResponse.json({ success: true });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(user.role));
  return response;
}
