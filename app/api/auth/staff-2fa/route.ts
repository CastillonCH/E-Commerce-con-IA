import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions } from "@/lib/auth";
import { origenDePeticion, registrarEvento } from "@/lib/auditoria";
import { descifrar, resumen } from "@/lib/cifrado";
import { COOKIE_PRE_2FA, verificarTokenPre2fa } from "@/lib/doble-factor";
import { findUserByEmail, obtenerDatosTotp, registrarAcceso, registrarPasoTotp, usarCodigoRespaldo } from "@/lib/data/users-repo";
import { origenPermitido, respuestaOrigenInvalido } from "@/lib/origen";
import { consultarLimite, registrarIntento, reiniciarLimite, respuestaLimite } from "@/lib/rate-limit";
import { normalizarCodigoRespaldo, verificarTotp } from "@/lib/totp";

const esquema = z.object({ codigo: z.string().trim().min(6).max(20) });

// 5 códigos equivocados por cuenta cada 15 minutos.
const LIMITE_CODIGOS = { maximo: 5, ventanaMs: 15 * 60_000 };

/**
 * Login del personal, paso 2: código de 6 dígitos de la app de
 * autenticación, o un código de respaldo (XXXX-XXXX). Solo funciona con el
 * token de 5 minutos que entregó el paso 1.
 */
export async function POST(request: Request) {
  if (!origenPermitido(request)) return respuestaOrigenInvalido();
  const { ip, userAgent } = origenDePeticion(request);
  const store = await cookies();
  const pre = await verificarTokenPre2fa(store.get(COOKIE_PRE_2FA)?.value);
  if (!pre) {
    return NextResponse.json({ detail: "La verificación venció. Vuelve a ingresar tu contraseña.", reiniciar: true }, { status: 401 });
  }
  const evento = { portal: "panel" as const, email: pre.email, usuarioId: pre.usuarioId, ip, userAgent };

  const clave = `2fa:usuario:${pre.usuarioId}`;
  const estado = consultarLimite(clave, LIMITE_CODIGOS.maximo, LIMITE_CODIGOS.ventanaMs);
  if (!estado.permitido) {
    await registrarEvento({ ...evento, tipo: "login_bloqueado", resultado: "bloqueo", detalle: { por: "codigos_2fa" } });
    const respuesta = respuestaLimite(estado.reintentarEn);
    respuesta.cookies.delete({ name: COOKIE_PRE_2FA, path: "/api/auth" });
    return respuesta;
  }

  const parsed = esquema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ detail: "Escribe el código de 6 dígitos." }, { status: 400 });

  const usuario = await findUserByEmail(pre.email);
  const datos = usuario?.id === pre.usuarioId ? await obtenerDatosTotp(pre.usuarioId) : null;
  if (!usuario || !usuario.activo || usuario.role === "CLIENT" || !datos?.activado || !datos.secretoCifrado) {
    return NextResponse.json({ detail: "La verificación venció. Vuelve a ingresar tu contraseña.", reiniciar: true }, { status: 401 });
  }

  const codigo = parsed.data.codigo;
  let valido = false;
  let metodo: "app" | "respaldo" = "app";
  if (/^\d{6}$/.test(codigo.replace(/\s/g, ""))) {
    const paso = verificarTotp(descifrar(datos.secretoCifrado), codigo, datos.ultimoPaso);
    // registrarPasoTotp es atómico: un mismo código no sirve dos veces.
    valido = paso !== null && (await registrarPasoTotp(pre.usuarioId, paso));
  } else {
    metodo = "respaldo";
    const quedan = await usarCodigoRespaldo(pre.usuarioId, resumen(normalizarCodigoRespaldo(codigo)));
    valido = quedan !== null;
    if (valido) await registrarEvento({ ...evento, tipo: "codigo_respaldo_usado", resultado: "info", detalle: { quedan } });
  }

  if (!valido) {
    registrarIntento(clave);
    await registrarEvento({ ...evento, tipo: "login_2fa", resultado: "fallo", detalle: { metodo } });
    return NextResponse.json({ detail: "Código incorrecto o ya usado. Revisa tu app de autenticación." }, { status: 401 });
  }

  reiniciarLimite(clave);
  await registrarAcceso(usuario.id);
  await registrarEvento({ ...evento, tipo: "login_2fa", resultado: "exito", detalle: { metodo } });

  const token = await createSessionToken({ role: usuario.role, name: usuario.nombre, email: usuario.email, provider: "credentials" });
  const response = NextResponse.json({ success: true, role: usuario.role, debeCambiarPassword: usuario.debeCambiarPassword });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(usuario.role));
  response.cookies.delete({ name: COOKIE_PRE_2FA, path: "/api/auth" });
  return response;
}
