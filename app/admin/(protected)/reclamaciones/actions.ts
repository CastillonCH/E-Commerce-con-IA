"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStaffSession } from "@/lib/auth";
import { responderReclamacion } from "@/lib/data/reclamaciones-repo";

const esquema = z.object({
  id: z.string().regex(/^\d+$/),
  respuesta: z
    .string()
    .trim()
    .min(10, "Escribe la respuesta (mínimo 10 caracteres).")
    .max(3000, "La respuesta no puede superar los 3000 caracteres."),
});

export interface ResultadoRespuesta {
  success: boolean;
  error?: string;
}

/**
 * Registra la respuesta del proveedor. El envío al correo del consumidor
 * se hace desde el correo de atención de la empresa (la plataforma todavía
 * no tiene un servidor de correo configurado): el panel arma el mensaje.
 */
export async function responderReclamacionAction(id: string, respuesta: string): Promise<ResultadoRespuesta> {
  const admin = await getStaffSession(["ADMIN"]);
  if (!admin) return { success: false, error: "No autorizado." };

  const parsed = esquema.safeParse({ id, respuesta });
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." };

  const ok = await responderReclamacion(parsed.data.id, parsed.data.respuesta, admin.email);
  if (!ok) return { success: false, error: "Esa hoja ya fue respondida." };
  revalidatePath("/admin/reclamaciones");
  return { success: true };
}
