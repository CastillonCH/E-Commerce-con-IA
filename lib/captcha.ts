import "server-only";
import { createHash, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { getServerEnv } from "@/lib/env.server";
import { consultarLimite } from "@/lib/rate-limit";

/**
 * CAPTCHA propio de "prueba de trabajo" (el mismo principio que ALTCHA o
 * Friendly Captcha): el servidor elige un número secreto y entrega solo
 * SHA-256(sal + número) firmado con HMAC; el navegador tiene que encontrar
 * el número probando uno por uno (≈ 1-2 s en una PC, decenas de miles de
 * cálculos). Para una persona es un clic; para un robot que prueba miles
 * de contraseñas, cada intento se vuelve caro.
 *
 * Por qué propio y no reCAPTCHA/Turnstile: no envía datos del cliente a
 * terceros (Ley 29733), no depende de cuentas ni claves externas y funciona
 * sin internet en las pruebas.
 *
 * Se exige recién después de FALLOS_PARA_CAPTCHA intentos fallidos.
 */
export const FALLOS_PARA_CAPTCHA = 3;
export const VENTANA_FALLOS_MS = 15 * 60_000;
const MAXIMO_NUMERO = 150_000;
const VIGENCIA_MS = 5 * 60_000;

function claveHmac(): Buffer {
  const { AUTH_SECRET } = getServerEnv();
  return Buffer.from(hkdfSync("sha256", AUTH_SECRET, "novastore", "captcha", 32));
}

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");
const firmar = (texto: string) => createHmac("sha256", claveHmac()).update(texto).digest("hex");

export interface DesafioCaptcha {
  algoritmo: "SHA-256";
  desafio: string;
  sal: string;
  maximo: number;
  firma: string;
}

export interface SolucionCaptcha {
  sal: string;
  numero: number;
  desafio: string;
  firma: string;
}

export function crearDesafio(): DesafioCaptcha {
  const expira = Date.now() + VIGENCIA_MS;
  const sal = `${randomBytes(12).toString("hex")}?expira=${expira}`;
  const numero = randomInt(0, MAXIMO_NUMERO);
  const desafio = sha256(`${sal}${numero}`);
  return { algoritmo: "SHA-256", desafio, sal, maximo: MAXIMO_NUMERO, firma: firmar(desafio) };
}

// Soluciones ya usadas (hasta que vencen): un desafío resuelto sirve una vez.
const usados = new Map<string, number>();

function iguales(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function verificarSolucion(solucion: unknown): boolean {
  if (!solucion || typeof solucion !== "object") return false;
  const { sal, numero, desafio, firma } = solucion as Partial<SolucionCaptcha>;
  if (typeof sal !== "string" || typeof desafio !== "string" || typeof firma !== "string") return false;
  if (typeof numero !== "number" || !Number.isInteger(numero) || numero < 0 || numero > MAXIMO_NUMERO) return false;
  if (sal.length > 100 || desafio.length !== 64 || firma.length !== 64) return false;

  const expira = Number(/[?&]expira=(\d+)/.exec(sal)?.[1]);
  const ahora = Date.now();
  if (!expira || expira < ahora) return false;
  if (!iguales(firma, firmar(desafio))) return false;
  if (!iguales(desafio, sha256(`${sal}${numero}`))) return false;

  for (const [clave, vence] of usados) if (vence < ahora) usados.delete(clave);
  if (usados.has(desafio)) return false;
  usados.set(desafio, expira);
  return true;
}

/** ¿Ya hubo suficientes fallos (por correo o por IP) para pedir CAPTCHA? */
export function captchaRequerido(clavesDeFallos: string[]): boolean {
  return clavesDeFallos.some(
    (clave) => !consultarLimite(clave, FALLOS_PARA_CAPTCHA, VENTANA_FALLOS_MS).permitido,
  );
}
