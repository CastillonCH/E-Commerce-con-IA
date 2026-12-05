"use server";

import { z } from "zod";
import { canManageProducts, getSession } from "@/lib/auth";
import { registrarEvento } from "@/lib/auditoria";
import { descifrar, resumen } from "@/lib/cifrado";
import {
  activarTotp,
  findUserByEmail,
  obtenerDatosTotp,
  reemplazarCodigosRespaldo,
  registrarPasoTotp,
} from "@/lib/data/users-repo";
import { consultarLimite, registrarIntento, reiniciarLimite } from "@/lib/rate-limit";
import { generarCodigosRespaldo, normalizarCodigoRespaldo, verificarTotp } from "@/lib/totp";

export interface ResultadoDobleFactor {
  success: boolean;
  error?: string;
  codigosRespaldo?: string[];
}

const codigoSchema = z.string().trim().regex(/^\d{6}$/, "Escribe los 6 dígitos que muestra tu app.");
const LIMITE = { maximo: 5, ventanaMs: 15 * 60_000 };

async function personalActual() {
  const session = await getSession();
  if (!session || !canManageProducts(session.role)) return null;
  const usuario = await findUserByEmail(session.email);
  return usuario ? { session, usuario } : null;
}

async function nuevosCodigos(): Promise<{ codigos: string[]; resumenes: string[] }> {
  const codigos = generarCodigosRespaldo();
  return { codigos, resumenes: codigos.map((c) => resumen(normalizarCodigoRespaldo(c))) };
}

/** Confirma la configuración con el primer código que muestra la app. */
export async function confirmarDobleFactorAction(codigo: string): Promise<ResultadoDobleFactor> {
  const actual = await personalActual();
  if (!actual) return { success: false, error: "No autorizado." };
  const parsed = codigoSchema.safeParse(codigo);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message };

  const clave = `2fa:config:${actual.usuario.id}`;
  if (!consultarLimite(clave, LIMITE.maximo, LIMITE.ventanaMs).permitido) {
    return { success: false, error: "Demasiados intentos. Espera 15 minutos." };
  }

  const datos = await obtenerDatosTotp(actual.usuario.id);
  if (!datos?.secretoCifrado || datos.activado) return { success: false, error: "Recarga la página para generar un código QR nuevo." };

  const paso = verificarTotp(descifrar(datos.secretoCifrado), parsed.data, null);
  if (paso === null) {
    registrarIntento(clave);
    return { success: false, error: "El código no coincide. Revisa que la hora de tu celular sea automática." };
  }
  const { codigos, resumenes } = await nuevosCodigos();
  if (!(await activarTotp(actual.usuario.id, paso, resumenes))) {
    return { success: false, error: "Recarga la página para generar un código QR nuevo." };
  }
  reiniciarLimite(clave);
  await registrarEvento({ tipo: "2fa_activado", resultado: "exito", portal: "panel", email: actual.usuario.email, usuarioId: actual.usuario.id });
  return { success: true, codigosRespaldo: codigos };
}

/** Genera códigos de respaldo nuevos (los anteriores dejan de servir). */
export async function regenerarCodigosAction(codigo: string): Promise<ResultadoDobleFactor> {
  const actual = await personalActual();
  if (!actual) return { success: false, error: "No autorizado." };
  const parsed = codigoSchema.safeParse(codigo);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message };

  const clave = `2fa:config:${actual.usuario.id}`;
  if (!consultarLimite(clave, LIMITE.maximo, LIMITE.ventanaMs).permitido) {
    return { success: false, error: "Demasiados intentos. Espera 15 minutos." };
  }
  const datos = await obtenerDatosTotp(actual.usuario.id);
  if (!datos?.activado || !datos.secretoCifrado) return { success: false, error: "Primero configura el doble factor." };

  const paso = verificarTotp(descifrar(datos.secretoCifrado), parsed.data, datos.ultimoPaso);
  if (paso === null || !(await registrarPasoTotp(actual.usuario.id, paso))) {
    registrarIntento(clave);
    return { success: false, error: "Código incorrecto o ya usado." };
  }
  const { codigos, resumenes } = await nuevosCodigos();
  await reemplazarCodigosRespaldo(actual.usuario.id, resumenes);
  reiniciarLimite(clave);
  await registrarEvento({ tipo: "codigos_respaldo_regenerados", resultado: "info", portal: "panel", email: actual.usuario.email, usuarioId: actual.usuario.id });
  return { success: true, codigosRespaldo: codigos };
}
