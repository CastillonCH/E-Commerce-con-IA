"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { registrarReclamacion } from "@/lib/data/reclamaciones-repo";
import { formatoFecha } from "@/lib/dias-habiles";
import { LIMITES, consumirLimite } from "@/lib/rate-limit";

const vacioAUndefined = (valor: unknown) =>
  typeof valor === "string" && valor.trim() === "" ? undefined : valor;

const esquema = z
  .object({
    nombre: z.string().trim().min(3, "Escribe tu nombre completo.").max(120),
    tipoDocumento: z.enum(["DNI", "CE", "PASAPORTE", "RUC"]),
    numeroDocumento: z.string().trim().min(6, "Número de documento inválido.").max(20).regex(/^[A-Za-z0-9-]+$/, "Número de documento inválido."),
    domicilio: z.string().trim().min(5, "Escribe tu domicilio.").max(200),
    telefono: z.preprocess(vacioAUndefined, z.string().trim().max(20).regex(/^[0-9+\s-]+$/, "Teléfono inválido.").optional()),
    email: z.email("Correo inválido.").trim().max(254),
    menorDeEdad: z.boolean(),
    apoderadoNombre: z.preprocess(vacioAUndefined, z.string().trim().min(3).max(120).optional()),
    tipoBien: z.enum(["producto", "servicio"]),
    pedidoCodigo: z.preprocess(vacioAUndefined, z.string().trim().max(20).optional()),
    montoReclamado: z.preprocess(
      (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
      z.number().nonnegative("El monto no puede ser negativo.").max(1_000_000).optional(),
    ),
    descripcionBien: z.string().trim().min(3, "Describe el producto o servicio.").max(300),
    tipo: z.enum(["reclamo", "queja"]),
    detalle: z.string().trim().min(10, "Cuéntanos el detalle (mínimo 10 caracteres).").max(3000),
    pedidoConsumidor: z.string().trim().min(5, "Indica qué solicitas (mínimo 5 caracteres).").max(1500),
    aceptaDeclaracion: z.literal(true, { message: "Debes confirmar que la información es verdadera." }),
  })
  .refine((d) => !d.menorDeEdad || d.apoderadoNombre, {
    message: "Si eres menor de edad, indica el nombre de tu padre, madre o apoderado.",
    path: ["apoderadoNombre"],
  });

export interface ResultadoReclamo {
  success: boolean;
  error?: string;
  codigo?: string;
  fecha?: string;
  fechaLimite?: string;
}

export async function registrarReclamoAction(input: unknown): Promise<ResultadoReclamo> {
  const cabeceras = await headers();
  const ip = cabeceras.get("x-forwarded-for")?.split(",")[0]?.trim() || cabeceras.get("x-real-ip") || "local";
  const limite = consumirLimite(`reclamo:ip:${ip}`, LIMITES.reclamoPorIp.maximo, LIMITES.reclamoPorIp.ventanaMs);
  if (!limite.permitido) {
    return { success: false, error: "Recibimos varias hojas desde tu conexión. Vuelve a intentarlo en una hora." };
  }

  const parsed = esquema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." };

  const session = await getSession();
  const { aceptaDeclaracion: _declaracion, ...datos } = parsed.data;
  void _declaracion;
  try {
    const reclamacion = await registrarReclamacion(datos, session?.role === "CLIENT" ? session.email : null);
    return {
      success: true,
      codigo: reclamacion.codigo,
      fecha: new Date(reclamacion.creadoEn).toLocaleString("es-PE", { timeZone: "America/Lima" }),
      fechaLimite: formatoFecha(reclamacion.fechaLimite),
    };
  } catch (error) {
    console.error("registrarReclamoAction", error);
    return { success: false, error: "No se pudo registrar tu hoja. Inténtalo de nuevo en unos minutos." };
  }
}
