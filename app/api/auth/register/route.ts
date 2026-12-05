import { NextResponse } from "next/server";
import { z } from "zod";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from "@/lib/auth";
import { createClient } from "@/lib/data/users-repo";
import { origenPermitido, respuestaOrigenInvalido } from "@/lib/origen";
import { origenDePeticion, registrarEvento } from "@/lib/auditoria";
import { LIMITES, consumirLimite, ipDelCliente, respuestaLimite } from "@/lib/rate-limit";

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  // Mínimo 8 (recomendación NIST SP 800-63B) y máximo 72: bcrypt ignora lo
  // que pase de 72 bytes.
  password: z.string().min(8).max(72),
  // Aceptación de Términos y Política de Privacidad (obligatoria) y
  // consentimiento para publicidad (opcional y expreso, Ley 29733).
  aceptaTerminos: z.literal(true),
  aceptaPublicidad: z.boolean().optional(),
});

export async function POST(request: Request) {
  if (!origenPermitido(request)) return respuestaOrigenInvalido();

  const limite = consumirLimite(`registro:ip:${ipDelCliente(request)}`, LIMITES.registroPorIp.maximo, LIMITES.registroPorIp.ventanaMs);
  if (!limite.permitido) return respuestaLimite(limite.reintentarEn);

  const body = await request.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    const faltaAceptar = parsed.error.issues.some((i) => i.path[0] === "aceptaTerminos");
    return NextResponse.json(
      {
        detail: faltaAceptar
          ? "Debes aceptar los Términos y condiciones y la Política de privacidad."
          : "Nombre, email y contraseña son obligatorios (contraseña: entre 8 y 72 caracteres)",
      },
      { status: 400 },
    );
  }

  let user;
  try {
    // Siempre crea una cuenta CLIENT — el registro público nunca puede
    // elegir rol.
    user = await createClient({
      name: parsed.data.name,
      email: parsed.data.email,
      password: parsed.data.password,
      consentimientoPublicidad: parsed.data.aceptaPublicidad === true,
    });
  } catch {
    return NextResponse.json(
      { detail: "Ya existe una cuenta con ese correo" },
      { status: 409 },
    );
  }

  const { ip, userAgent } = origenDePeticion(request);
  await registrarEvento({ tipo: "registro", resultado: "exito", portal: "tienda", email: user.email, usuarioId: user.id, ip, userAgent });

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
