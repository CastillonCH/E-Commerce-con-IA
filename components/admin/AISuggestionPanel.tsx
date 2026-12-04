import { AlertTriangle, CheckCircle2, Sparkles, XCircle } from "lucide-react";
import type { AIResultado } from "@/types";
import { cn } from "@/lib/utils";
import { BarraProbabilidad, ConfianzaIA } from "@/components/admin/ConfianzaIA";

export function AISuggestionPanel({
  resultado,
  categoriaManual,
}: {
  resultado: AIResultado;
  categoriaManual: string;
}) {
  const coincide = resultado.categoria === categoriaManual;

  return (
    <div className="overflow-hidden rounded-2xl border border-indigo-200 bg-white shadow-sm">
      <div className="flex items-center gap-2 bg-gradient-to-r from-brand to-indigo-600 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-[#fff]">
        <Sparkles className="h-3.5 w-3.5" />
        Resultado de la IA
      </div>
      <div className="p-4">
        {resultado.modo === "demo" && (
          <p className="mb-3 flex items-center gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            Modo demostración: el servicio de IA todavía no tiene un modelo entrenado — esto es una sugerencia por
            palabras clave, no una predicción real.
          </p>
        )}

        <div className="flex items-center gap-4">
          <ConfianzaIA confianza={resultado.confidence} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900">La IA sugiere: {resultado.categoria}</p>
            <p
              className={cn(
                "mt-1.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
                coincide ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800",
              )}
            >
              {coincide ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Coincide con la categoría que elegiste
                </>
              ) : (
                <>
                  <XCircle className="h-3.5 w-3.5" />
                  No coincide con tu elección (&ldquo;{categoriaManual}&rdquo;)
                </>
              )}
            </p>
          </div>
        </div>

        {resultado.topK.length > 0 && (
          <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-3">
            {resultado.topK.slice(0, 3).map((entrada, i) => (
              <BarraProbabilidad key={entrada.categoria} etiqueta={entrada.categoria} prob={entrada.prob} activa={i === 0} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
