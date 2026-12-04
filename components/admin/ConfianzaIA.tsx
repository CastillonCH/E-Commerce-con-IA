import { cn } from "@/lib/utils";

// Anillo con el % de confianza de la IA. Verde si alcanza el umbral de
// publicación automática, ámbar si irá a revisión humana.
export function ConfianzaIA({
  confianza,
  umbral,
  tamano = 88,
}: {
  confianza: number;
  umbral?: number | null;
  tamano?: number;
}) {
  const pct = Math.round(confianza * 100);
  const radio = 40;
  const circ = 2 * Math.PI * radio;
  const alta = umbral == null ? confianza >= 0.6 : confianza >= umbral;
  return (
    <div className="relative shrink-0" style={{ width: tamano, height: tamano }}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={radio} fill="none" strokeWidth="10" className="stroke-slate-200" />
        <circle
          cx="50"
          cy="50"
          r={radio}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - confianza)}
          className={cn("transition-[stroke-dashoffset] duration-700", alta ? "stroke-emerald-500" : "stroke-amber-500")}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl font-bold text-slate-900">{pct}%</span>
        <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">confianza</span>
      </div>
    </div>
  );
}

export function BarraProbabilidad({ etiqueta, prob, activa = false }: { etiqueta: string; prob: number; activa?: boolean }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className={cn("w-40 shrink-0 truncate", activa ? "font-semibold text-slate-900" : "text-slate-600")}>
        {etiqueta}
      </span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
        <div
          className={cn("h-full rounded-full", activa ? "bg-gradient-to-r from-brand to-indigo-500" : "bg-slate-400")}
          style={{ width: `${Math.max(2, Math.round(prob * 100))}%` }}
        />
      </div>
      <span className="w-10 shrink-0 text-right tabular-nums text-slate-600">{Math.round(prob * 100)}%</span>
    </div>
  );
}
