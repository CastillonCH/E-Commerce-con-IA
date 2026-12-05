import { NextResponse } from "next/server";
import { crearDesafio } from "@/lib/captcha";
import { consumirLimite, ipDelCliente, respuestaLimite } from "@/lib/rate-limit";

// Entrega un desafío nuevo del CAPTCHA (ver lib/captcha.ts). Sin estado en
// el servidor: el desafío va firmado. Limitado para que no se pueda pedir
// en masa.
export async function GET(request: Request) {
  const uso = consumirLimite(`captcha:ip:${ipDelCliente(request)}`, 30, 60_000);
  if (!uso.permitido) return respuestaLimite(uso.reintentarEn);
  return NextResponse.json(crearDesafio(), { headers: { "Cache-Control": "no-store" } });
}
