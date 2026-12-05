"use server";

import { z } from "zod";
import { cookies } from "next/headers";
import { SESSION_COOKIE, canManageProducts, createSessionToken, getSession, sessionCookieOptions } from "@/lib/auth";
import { cambiarPassword } from "@/lib/data/users-repo";
import { registrarEvento } from "@/lib/auditoria";

export interface CambiarClaveResult {
  success: boolean;
  error?: string;
}

// El personal entra al panel con datos de clientes y pedidos: se le exige
// una contraseña algo más fuerte que al cliente (mínimo 10, con letras y
// números).
const schema = z
  .object({
    actual: z.string().min(1, "Escribe tu contraseña actual."),
    nueva: z
      .string()
      .min(10, "La nueva contraseña debe tener al menos 10 caracteres.")
      .max(72, "La nueva contraseña no puede superar los 72 caracteres.")
      .regex(/[A-Za-z]/, "La nueva contraseña debe tener al menos una letra.")
      .regex(/\d/, "La nueva contraseña debe tener al menos un número."),
    confirmacion: z.string(),
  })
  .refine((datos) => datos.nueva === datos.confirmacion, {
    message: "La confirmación no coincide con la nueva contraseña.",
    path: ["confirmacion"],
  });

export async function cambiarClaveAction(input: unknown): Promise<CambiarClaveResult> {
  const session = await getSession();
  if (!session || !canManageProducts(session.role)) return { success: false, error: "No autorizado." };

  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  }

  const resultado = await cambiarPassword(session.email, parsed.data.actual, parsed.data.nueva);
  if (resultado === "actual_incorrecta") return { success: false, error: "La contraseña actual no es correcta." };
  if (resultado === "igual_a_la_actual") {
    return { success: false, error: "La nueva contraseña debe ser distinta de la actual." };
  }
  await registrarEvento({ tipo: "password_cambiado", resultado: "exito", portal: "panel", email: session.email });
  // cambiarPassword cerró todas las sesiones anteriores; quien la cambió
  // sigue dentro con un token nuevo.
  const token = await createSessionToken({
    role: session.role,
    name: session.name,
    email: session.email,
    provider: session.provider,
  });
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(session.role));
  return { success: true };
}
