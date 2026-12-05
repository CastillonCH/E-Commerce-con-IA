import "server-only";
import { query, queryOne } from "@/lib/db";
import { PLAZO_RESPUESTA_DIAS_HABILES, hoyEnLima, sumarDiasHabiles } from "@/lib/dias-habiles";

export type TipoReclamacion = "reclamo" | "queja";
export type EstadoReclamacion = "pendiente" | "respondido";

export interface NuevaReclamacion {
  nombre: string;
  tipoDocumento: "DNI" | "CE" | "PASAPORTE" | "RUC";
  numeroDocumento: string;
  domicilio: string;
  telefono?: string;
  email: string;
  menorDeEdad: boolean;
  apoderadoNombre?: string;
  tipoBien: "producto" | "servicio";
  pedidoCodigo?: string;
  montoReclamado?: number;
  descripcionBien: string;
  tipo: TipoReclamacion;
  detalle: string;
  pedidoConsumidor: string;
}

export interface Reclamacion extends NuevaReclamacion {
  id: string;
  codigo: string;
  creadoEn: string;
  fechaLimite: Date;
  estado: EstadoReclamacion;
  respuesta: string | null;
  respondidoEn: string | null;
  respondidoPor: string | null;
}

interface Fila {
  id: string;
  codigo: string;
  creado_en: Date;
  fecha_limite: Date;
  nombre: string;
  tipo_documento: NuevaReclamacion["tipoDocumento"];
  numero_documento: string;
  domicilio: string;
  telefono: string | null;
  email: string;
  menor_de_edad: boolean;
  apoderado_nombre: string | null;
  tipo_bien: NuevaReclamacion["tipoBien"];
  pedido_codigo: string | null;
  monto_reclamado: number | null;
  descripcion_bien: string;
  tipo: TipoReclamacion;
  detalle: string;
  pedido_consumidor: string;
  estado: EstadoReclamacion;
  respuesta: string | null;
  respondido_en: Date | null;
  respondido_por: string | null;
}

function aReclamacion(f: Fila): Reclamacion {
  return {
    id: f.id,
    codigo: f.codigo,
    creadoEn: f.creado_en.toISOString(),
    // `date` de Postgres llega como medianoche local del servidor: se
    // normaliza a medianoche UTC para comparar con dias-habiles.ts.
    fechaLimite: new Date(Date.UTC(f.fecha_limite.getFullYear(), f.fecha_limite.getMonth(), f.fecha_limite.getDate())),
    nombre: f.nombre,
    tipoDocumento: f.tipo_documento,
    numeroDocumento: f.numero_documento,
    domicilio: f.domicilio,
    telefono: f.telefono ?? undefined,
    email: f.email,
    menorDeEdad: f.menor_de_edad,
    apoderadoNombre: f.apoderado_nombre ?? undefined,
    tipoBien: f.tipo_bien,
    pedidoCodigo: f.pedido_codigo ?? undefined,
    montoReclamado: f.monto_reclamado ?? undefined,
    descripcionBien: f.descripcion_bien,
    tipo: f.tipo,
    detalle: f.detalle,
    pedidoConsumidor: f.pedido_consumidor,
    estado: f.estado,
    respuesta: f.respuesta,
    respondidoEn: f.respondido_en?.toISOString() ?? null,
    respondidoPor: f.respondido_por,
  };
}

const COLUMNAS = `r.id::text, r.codigo, r.creado_en, r.fecha_limite, r.nombre, r.tipo_documento,
  r.numero_documento, r.domicilio, r.telefono, r.email::text, r.menor_de_edad, r.apoderado_nombre,
  r.tipo_bien, r.pedido_codigo, r.monto_reclamado::float8 AS monto_reclamado, r.descripcion_bien,
  r.tipo, r.detalle, r.pedido_consumidor, r.estado, r.respuesta, r.respondido_en,
  u.nombre AS respondido_por`;

/** Registra la hoja de reclamación y devuelve su número correlativo. */
export async function registrarReclamacion(
  datos: NuevaReclamacion,
  usuarioEmail: string | null,
): Promise<Reclamacion> {
  const limite = sumarDiasHabiles(hoyEnLima(), PLAZO_RESPUESTA_DIAS_HABILES).toISOString().slice(0, 10);
  const fila = await queryOne<{ id: string }>(
    `INSERT INTO reclamaciones (
        fecha_limite, usuario_id, nombre, tipo_documento, numero_documento, domicilio, telefono, email,
        menor_de_edad, apoderado_nombre, tipo_bien, pedido_codigo, monto_reclamado, descripcion_bien,
        tipo, detalle, pedido_consumidor)
     VALUES ($1::date, (SELECT id FROM usuarios WHERE email = $2), $3, $4, $5, $6, $7, $8,
             $9, $10, $11, $12, $13, $14, $15, $16, $17)
     RETURNING id::text`,
    [
      limite,
      usuarioEmail,
      datos.nombre,
      datos.tipoDocumento,
      datos.numeroDocumento,
      datos.domicilio,
      datos.telefono ?? null,
      datos.email,
      datos.menorDeEdad,
      datos.menorDeEdad ? (datos.apoderadoNombre ?? null) : null,
      datos.tipoBien,
      datos.pedidoCodigo ?? null,
      datos.montoReclamado ?? null,
      datos.descripcionBien,
      datos.tipo,
      datos.detalle,
      datos.pedidoConsumidor,
    ],
  );
  const creada = await obtenerReclamacion(fila!.id);
  return creada!;
}

export async function obtenerReclamacion(id: string): Promise<Reclamacion | null> {
  const fila = await queryOne<Fila>(
    `SELECT ${COLUMNAS} FROM reclamaciones r LEFT JOIN usuarios u ON u.id = r.respondido_por WHERE r.id = $1`,
    [id],
  );
  return fila ? aReclamacion(fila) : null;
}

/** Pendientes primero (las que vencen antes arriba), luego las respondidas. */
export async function listarReclamaciones(): Promise<Reclamacion[]> {
  const filas = await query<Fila>(
    `SELECT ${COLUMNAS}
       FROM reclamaciones r LEFT JOIN usuarios u ON u.id = r.respondido_por
      ORDER BY (r.estado = 'pendiente') DESC, r.fecha_limite, r.creado_en DESC`,
  );
  return filas.map(aReclamacion);
}

/** Registra la respuesta del proveedor. false si ya estaba respondida. */
export async function responderReclamacion(id: string, respuesta: string, adminEmail: string): Promise<boolean> {
  const fila = await queryOne<{ id: string }>(
    `UPDATE reclamaciones
        SET estado = 'respondido', respuesta = $2, respondido_en = now(),
            respondido_por = (SELECT id FROM usuarios WHERE email = $3)
      WHERE id = $1 AND estado = 'pendiente'
      RETURNING id::text`,
    [id, respuesta, adminEmail],
  );
  return fila !== null;
}

export async function contarReclamacionesPendientes(): Promise<number> {
  const fila = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM reclamaciones WHERE estado = 'pendiente'`);
  return fila?.n ?? 0;
}
