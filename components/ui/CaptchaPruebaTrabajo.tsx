"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, ShieldQuestion } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SolucionCaptcha {
  sal: string;
  numero: number;
  desafio: string;
  firma: string;
}

interface Desafio {
  algoritmo: "SHA-256";
  desafio: string;
  sal: string;
  maximo: number;
  firma: string;
}

async function sha256Hex(texto: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Verificación anti-robot (ver lib/captcha.ts): al marcar la casilla, el
 * navegador resuelve un desafío de prueba de trabajo (1-2 segundos). No
 * envía datos a terceros.
 */
export function CaptchaPruebaTrabajo({
  onResuelto,
  className,
}: {
  onResuelto: (solucion: SolucionCaptcha | null) => void;
  className?: string;
}) {
  const [estado, setEstado] = useState<"inicial" | "resolviendo" | "listo" | "error">("inicial");
  const [progreso, setProgreso] = useState(0);

  async function resolver() {
    if (estado === "resolviendo" || estado === "listo") return;
    setEstado("resolviendo");
    setProgreso(0);
    onResuelto(null);
    try {
      const respuesta = await fetch("/api/captcha", { cache: "no-store" });
      if (!respuesta.ok) throw new Error("sin desafío");
      const d = (await respuesta.json()) as Desafio;
      for (let numero = 0; numero <= d.maximo; numero++) {
        if ((await sha256Hex(`${d.sal}${numero}`)) === d.desafio) {
          setEstado("listo");
          onResuelto({ sal: d.sal, numero, desafio: d.desafio, firma: d.firma });
          return;
        }
        if (numero % 2000 === 0) setProgreso(Math.round((numero / d.maximo) * 100));
      }
      throw new Error("sin solución");
    } catch {
      setEstado("error");
    }
  }

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-lg border px-3 py-3 text-sm",
        estado === "listo" ? "border-emerald-300 bg-emerald-50" : "border-slate-300 bg-slate-50",
        className,
      )}
      data-testid="captcha"
    >
      {estado === "listo" ? (
        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden />
      ) : estado === "resolviendo" ? (
        <Loader2 className="h-5 w-5 shrink-0 animate-spin text-slate-500" aria-hidden />
      ) : (
        <input
          id="captcha"
          type="checkbox"
          checked={false}
          onChange={resolver}
          className="h-5 w-5 shrink-0"
          aria-describedby="captcha-ayuda"
        />
      )}
      <div className="flex-1">
        <label htmlFor="captcha" className="font-medium text-slate-800">
          {estado === "listo"
            ? "Verificado: no eres un robot"
            : estado === "resolviendo"
              ? `Verificando… ${progreso} %`
              : "No soy un robot"}
        </label>
        <p id="captcha-ayuda" className="text-xs text-slate-500">
          {estado === "error"
            ? "No se pudo verificar. Marca la casilla otra vez."
            : "Por seguridad, tras varios intentos fallidos pedimos esta verificación."}
        </p>
      </div>
      <ShieldQuestion className="h-5 w-5 shrink-0 text-slate-400" aria-hidden />
    </div>
  );
}
