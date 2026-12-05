import "server-only";
import { NextResponse } from "next/server";

/**
 * Límite de intentos en memoria (ventana deslizante por clave).
 *
 * Protege el login, el registro y el asistente de fuerza bruta y de
 * saturar el servicio de IA. Vive en la memoria del proceso de Next: en un
 * despliegue con varias réplicas, cada una cuenta por separado; para eso
 * habría que moverlo a Redis o a la base de datos (mismo contrato).
 */
const ventanas = new Map<string, number[]>();
let ultimaLimpieza = Date.now();

export interface ResultadoLimite {
  permitido: boolean;
  /** Segundos que faltan para volver a intentar (si no está permitido). */
  reintentarEn: number;
}

function limpiar(ahora: number) {
  if (ahora - ultimaLimpieza < 60_000) return;
  ultimaLimpieza = ahora;
  for (const [clave, marcas] of ventanas) {
    if (marcas.length === 0 || ahora - marcas[marcas.length - 1] > 24 * 3600_000) ventanas.delete(clave);
  }
}

/** Consulta sin registrar un intento nuevo. */
export function consultarLimite(clave: string, maximo: number, ventanaMs: number): ResultadoLimite {
  const ahora = Date.now();
  const marcas = (ventanas.get(clave) ?? []).filter((t) => ahora - t < ventanaMs);
  ventanas.set(clave, marcas);
  if (marcas.length < maximo) return { permitido: true, reintentarEn: 0 };
  return { permitido: false, reintentarEn: Math.ceil((marcas[0] + ventanaMs - ahora) / 1000) };
}

/** Registra un intento (por ejemplo, una contraseña equivocada). */
export function registrarIntento(clave: string) {
  const ahora = Date.now();
  limpiar(ahora);
  const marcas = ventanas.get(clave) ?? [];
  marcas.push(ahora);
  ventanas.set(clave, marcas);
}

/** Consulta y registra en un solo paso (para límites de uso, no de fallos). */
export function consumirLimite(clave: string, maximo: number, ventanaMs: number): ResultadoLimite {
  const resultado = consultarLimite(clave, maximo, ventanaMs);
  if (resultado.permitido) registrarIntento(clave);
  return resultado;
}

/** Olvida los intentos fallidos (por ejemplo, tras un login correcto). */
export function reiniciarLimite(clave: string) {
  ventanas.delete(clave);
}

/** Solo para pruebas. */
export function reiniciarTodosLosLimites() {
  ventanas.clear();
}

/**
 * IP del cliente. Detrás de un proxy de confianza (Vercel, Azure, Nginx)
 * llega en x-forwarded-for; en local no hay cabecera y se usa "local".
 */
export function ipDelCliente(request: Request): string {
  const reenviada = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return reenviada || request.headers.get("x-real-ip") || "local";
}

export const LIMITES = {
  // Contraseña equivocada: 5 por correo y 20 por IP cada 15 minutos.
  loginPorCorreo: { maximo: 5, ventanaMs: 15 * 60_000 },
  loginPorIp: { maximo: 20, ventanaMs: 15 * 60_000 },
  // Cuentas nuevas: 10 por IP por hora.
  registroPorIp: { maximo: 10, ventanaMs: 60 * 60_000 },
  // Asistente: 30 mensajes y 10 fotos por minuto por IP.
  asistentePorIp: { maximo: 30, ventanaMs: 60_000 },
  asistenteFotoPorIp: { maximo: 10, ventanaMs: 60_000 },
  // Libro de reclamaciones: 5 por IP por hora.
  reclamoPorIp: { maximo: 5, ventanaMs: 60 * 60_000 },
} as const;

export function respuestaLimite(reintentarEn: number) {
  const minutos = Math.max(1, Math.ceil(reintentarEn / 60));
  return NextResponse.json(
    { detail: `Demasiados intentos. Vuelve a intentarlo en ${minutos} minuto${minutos === 1 ? "" : "s"}.` },
    { status: 429, headers: { "Retry-After": String(reintentarEn) } },
  );
}
