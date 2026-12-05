import "server-only";
import { query, queryOne } from "@/lib/db";
import { ipDelCliente } from "@/lib/rate-limit";

/**
 * Registro de auditoría de seguridad (tabla eventos_seguridad, de solo
 * inserción): quién intentó entrar, cuándo, desde qué IP y con qué
 * resultado. Nunca guarda contraseñas ni códigos.
 */
export type TipoEvento =
  | "login"
  | "login_2fa"
  | "login_bloqueado"
  | "captcha"
  | "2fa_activado"
  | "2fa_restablecido"
  | "codigos_respaldo_regenerados"
  | "codigo_respaldo_usado"
  | "password_cambiado"
  | "registro"
  | "logout";

export type ResultadoEvento = "exito" | "fallo" | "bloqueo" | "info";
export type Portal = "tienda" | "panel";

export interface DatosEvento {
  tipo: TipoEvento;
  resultado: ResultadoEvento;
  portal: Portal;
  email?: string | null;
  usuarioId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  detalle?: Record<string, unknown>;
}

/** Datos de red de la petición para el registro. */
export function origenDePeticion(request: Request): { ip: string; userAgent: string } {
  return { ip: ipDelCliente(request), userAgent: (request.headers.get("user-agent") ?? "").slice(0, 300) };
}

/**
 * Guarda el evento. Nunca lanza: si la base falla, el acceso no se bloquea
 * por la auditoría (se deja constancia en la consola del servidor).
 */
export async function registrarEvento(evento: DatosEvento): Promise<void> {
  try {
    await query(
      `INSERT INTO eventos_seguridad (tipo, resultado, portal, email, usuario_id, ip, user_agent, detalle)
       VALUES ($1, $2, $3, $4, $5::uuid, $6, $7, $8::jsonb)`,
      [
        evento.tipo,
        evento.resultado,
        evento.portal,
        evento.email?.trim().toLowerCase().slice(0, 254) ?? null,
        evento.usuarioId ?? null,
        evento.ip?.slice(0, 64) ?? null,
        evento.userAgent?.slice(0, 300) ?? null,
        JSON.stringify(evento.detalle ?? {}),
      ],
    );
    if (evento.resultado === "fallo" || evento.resultado === "bloqueo") {
      await revisarRafaga(evento);
    }
  } catch (error) {
    console.error("[auditoria] no se pudo registrar el evento", evento.tipo, error);
  }
}

// --- Alertas ------------------------------------------------------------
// Muchos fallos seguidos contra una misma cuenta o desde una misma IP son
// la huella de un ataque de fuerza bruta.
export const UMBRAL_ALERTA = { fallos: 10, minutos: 15 } as const;
const alertasEnviadas = new Map<string, number>();

async function revisarRafaga(evento: DatosEvento) {
  const claves: Array<["email" | "ip", string]> = [];
  if (evento.email) claves.push(["email", evento.email.trim().toLowerCase()]);
  if (evento.ip) claves.push(["ip", evento.ip]);
  for (const [campo, valor] of claves) {
    const fila = await queryOne<{ n: number }>(
      `SELECT count(*)::int AS n FROM eventos_seguridad
        WHERE resultado IN ('fallo', 'bloqueo') AND ${campo} = $1
          AND creado_en > now() - make_interval(mins => $2)`,
      [valor, UMBRAL_ALERTA.minutos],
    );
    const n = fila?.n ?? 0;
    const clave = `${campo}:${valor}`;
    const ultima = alertasEnviadas.get(clave) ?? 0;
    // Una alerta por clave cada 15 minutos (no una por cada intento).
    if (n >= UMBRAL_ALERTA.fallos && Date.now() - ultima > UMBRAL_ALERTA.minutos * 60_000) {
      alertasEnviadas.set(clave, Date.now());
      await enviarAlerta(`${n} intentos fallidos en ${UMBRAL_ALERTA.minutos} min ${campo === "ip" ? "desde la IP" : "contra la cuenta"} ${valor} (${evento.portal}).`);
    }
  }
}

/**
 * Aviso inmediato: siempre en el registro del servidor y, si está
 * configurado ALERTA_SEGURIDAD_WEBHOOK (Slack, Discord, Teams…), también
 * por ese canal. El panel /admin/auditoria muestra las alertas activas.
 */
async function enviarAlerta(mensaje: string) {
  console.warn(`[ALERTA DE SEGURIDAD] ${mensaje}`);
  const webhook = process.env.ALERTA_SEGURIDAD_WEBHOOK;
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `⚠️ NovaStore: ${mensaje}`, content: `⚠️ NovaStore: ${mensaje}` }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    console.error("[auditoria] no se pudo enviar la alerta al webhook", error);
  }
}

// --- Consultas para el panel ---------------------------------------------
export interface EventoSeguridad {
  id: string;
  fecha: string;
  tipo: TipoEvento;
  resultado: ResultadoEvento;
  portal: Portal;
  email: string | null;
  ip: string | null;
  userAgent: string | null;
  detalle: Record<string, unknown>;
}

export interface FiltrosEventos {
  resultado?: ResultadoEvento;
  portal?: Portal;
  buscar?: string;
  limite?: number;
}

export async function listarEventos(filtros: FiltrosEventos = {}): Promise<EventoSeguridad[]> {
  const condiciones: string[] = [];
  const params: unknown[] = [];
  if (filtros.resultado) {
    params.push(filtros.resultado);
    condiciones.push(`resultado = $${params.length}`);
  }
  if (filtros.portal) {
    params.push(filtros.portal);
    condiciones.push(`portal = $${params.length}`);
  }
  if (filtros.buscar) {
    params.push(`%${filtros.buscar.trim().toLowerCase()}%`);
    condiciones.push(`(lower(email::text) LIKE $${params.length} OR ip LIKE $${params.length})`);
  }
  params.push(Math.min(filtros.limite ?? 200, 500));
  const filas = await query<{
    id: string; creado_en: Date; tipo: TipoEvento; resultado: ResultadoEvento; portal: Portal;
    email: string | null; ip: string | null; user_agent: string | null; detalle: Record<string, unknown>;
  }>(
    `SELECT id::text, creado_en, tipo, resultado, portal, email::text, ip, user_agent, detalle
       FROM eventos_seguridad
      ${condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : ""}
      ORDER BY creado_en DESC, id DESC
      LIMIT $${params.length}`,
    params,
  );
  return filas.map((f) => ({
    id: f.id, fecha: f.creado_en.toISOString(), tipo: f.tipo, resultado: f.resultado, portal: f.portal,
    email: f.email, ip: f.ip, userAgent: f.user_agent, detalle: f.detalle,
  }));
}

export interface AlertaActiva {
  campo: "email" | "ip";
  valor: string;
  fallos: number;
  ultimo: string;
}

/** Cuentas o IPs con muchos fallos en las últimas 24 horas. */
export async function alertasActivas(): Promise<AlertaActiva[]> {
  const filas = await query<{ campo: "email" | "ip"; valor: string; fallos: number; ultimo: Date }>(
    `SELECT 'email' AS campo, email::text AS valor, count(*)::int AS fallos, max(creado_en) AS ultimo
       FROM eventos_seguridad
      WHERE resultado IN ('fallo', 'bloqueo') AND email IS NOT NULL AND creado_en > now() - interval '24 hours'
      GROUP BY email HAVING count(*) >= $1
     UNION ALL
     SELECT 'ip', ip, count(*)::int, max(creado_en)
       FROM eventos_seguridad
      WHERE resultado IN ('fallo', 'bloqueo') AND ip IS NOT NULL AND creado_en > now() - interval '24 hours'
      GROUP BY ip HAVING count(*) >= $1
     ORDER BY fallos DESC`,
    [UMBRAL_ALERTA.fallos],
  );
  return filas.map((f) => ({ campo: f.campo, valor: f.valor, fallos: f.fallos, ultimo: f.ultimo.toISOString() }));
}

export async function resumenUltimas24h(): Promise<{ exitos: number; fallos: number; bloqueos: number }> {
  const fila = await queryOne<{ exitos: number; fallos: number; bloqueos: number }>(
    `SELECT count(*) FILTER (WHERE resultado = 'exito')::int AS exitos,
            count(*) FILTER (WHERE resultado = 'fallo')::int AS fallos,
            count(*) FILTER (WHERE resultado = 'bloqueo')::int AS bloqueos
       FROM eventos_seguridad WHERE creado_en > now() - interval '24 hours'`,
  );
  return fila ?? { exitos: 0, fallos: 0, bloqueos: 0 };
}
