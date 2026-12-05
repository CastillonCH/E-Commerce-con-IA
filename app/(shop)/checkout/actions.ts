"use server";

import { z } from "zod";
import { getSession } from "@/lib/auth";
import { createOrder } from "@/lib/data/orders-repo";
import { PG_ERROR, isPgError } from "@/lib/db";

const placeOrderSchema = z.object({
  direccion: z.object({
    nombre: z.string().trim().min(1).max(120),
    direccion: z.string().trim().min(1).max(200),
    ciudad: z.string().trim().min(1).max(80),
    telefono: z.string().trim().min(1).max(20),
  }),
  metodoPago: z.enum(["tarjeta", "yape_plin", "contraentrega"]),
  // Solo productId + cantidad: el precio y el nombre los toma la base de
  // datos directo de `productos`, nunca de lo que mande el cliente (ver
  // lib/data/orders-repo.ts).
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        cantidad: z.number().int().positive().max(99),
      }),
    )
    .min(1)
    .max(50),
});

export interface PlaceOrderResult {
  success: boolean;
  orderId?: string;
  error?: string;
}

export async function placeOrder(input: unknown): Promise<PlaceOrderResult> {
  const session = await getSession();
  if (!session) {
    return { success: false, error: "Debes iniciar sesión para continuar." };
  }

  const parsed = placeOrderSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "Datos de pedido inválidos." };
  }

  const { direccion, metodoPago, items } = parsed.data;

  try {
    const order = await createOrder({
      clienteEmail: session.email,
      direccion,
      metodoPago,
      items,
    });
    return { success: true, orderId: order.id };
  } catch (error) {
    // Los triggers de pedidos (stock insuficiente, producto no disponible…)
    // lanzan check_violation con un mensaje en español pensado para el
    // cliente. Una restricción CHECK de la tabla también usa ese código, pero
    // su mensaje es técnico ("violates check constraint"): ese no se muestra,
    // igual que cualquier otro error interno.
    if (
      isPgError(error, PG_ERROR.CHECK_VIOLATION) &&
      error instanceof Error &&
      !/constraint/i.test(error.message)
    ) {
      return { success: false, error: error.message };
    }
    console.error("placeOrder", error);
    return { success: false, error: "No se pudo crear el pedido. Inténtalo de nuevo." };
  }
}
