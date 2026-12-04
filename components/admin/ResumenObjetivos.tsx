import { CheckCircle2, CircleAlert, Image as ImageIcon, Copy, Type, Target } from "lucide-react";
import { AUTOPUBLICACION, EN_PRODUCCION, ITERACIONES } from "@/lib/historial-iteraciones";
import { cn } from "@/lib/utils";

// Resumen visual del panel de modelos: semáforo por objetivo del proyecto y la
// evolución de las iteraciones (gráfico SVG propio, sin librerías).

type Estado = "cumple" | "parcial" | "no";

const ESTILO: Record<Estado, { caja: string; insignia: string; texto: string }> = {
  cumple: { caja: "border-emerald-200", insignia: "bg-emerald-50 text-emerald-700", texto: "Cumple" },
  parcial: { caja: "border-amber-200", insignia: "bg-amber-50 text-amber-800", texto: "Parcial" },
  no: { caja: "border-red-200", insignia: "bg-red-50 text-red-700", texto: "No alcanzado" },
};

const pct = (v: number) => `${(v * 100).toFixed(1).replace(".", ",")} %`;
const dec = (v: number) => v.toFixed(3).replace(".", ",");

export function ResumenObjetivos() {
  const p = EN_PRODUCCION;
  const tarjetas: { titulo: string; icono: typeof Target; estado: Estado; valor: string; meta: string; nota: string; avance: number }[] = [
    {
      titulo: `OE1 · Imagen (${p.imagen.nombre})`,
      icono: ImageIcon,
      estado: p.imagen.acc >= 0.8 && p.imagen.f1 >= 0.75 ? "cumple" : "no",
      valor: pct(p.imagen.acc),
      meta: "Meta: accuracy ≥ 80 % y F1 ≥ 0,75",
      nota: `F1 ${dec(p.imagen.f1)} · de ${pct(ITERACIONES[0].imagen.acc)} en la it. 1`,
      avance: p.imagen.acc / 0.8,
    },
    {
      titulo: "OE2 · Texto (multilingual-E5)",
      icono: Type,
      estado: p.beto.f1 >= 0.85 && p.beto.f1 > p.tfidf.f1 ? "cumple" : "no",
      valor: `F1 ${dec(p.beto.f1)}`,
      meta: "Meta: F1 ≥ 0,85 y mayor que TF-IDF",
      nota: `De F1 ${dec(ITERACIONES[0].beto.f1)} en la it. 1 · TF-IDF ${dec(p.tfidf.f1)}`,
      avance: p.beto.f1 / 0.85,
    },
    {
      titulo: "OE3 · Duplicados",
      icono: Copy,
      estado: (p.duplicadosPrecision ?? 0) >= 0.9 ? "cumple" : "no",
      valor: pct(p.duplicadosPrecision ?? 0),
      meta: "Meta: precisión ≥ 90 %",
      nota: "300 fichas repetidas en prueba, umbral elegido en validación",
      avance: (p.duplicadosPrecision ?? 0) / 0.9,
    },
    {
      titulo: "Objetivo general · Error ≤ 5 %",
      icono: Target,
      estado: AUTOPUBLICACION.error <= 0.05 ? "cumple" : "no",
      valor: pct(AUTOPUBLICACION.error),
      meta: `Error de lo que se publica solo (confianza ≥ ${AUTOPUBLICACION.umbral.toFixed(2).replace(".", ",")})`,
      nota: `${pct(AUTOPUBLICACION.cobertura)} de las fichas se publican solas; el resto pasa por revisión humana`,
      avance: 0.05 / AUTOPUBLICACION.error,
    },
  ];

  return (
    <section aria-labelledby="titulo-resumen" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="titulo-resumen" className="text-lg font-semibold text-slate-900">Objetivos del proyecto en producción</h2>
          <p className="text-sm text-slate-500">
            Iteración {p.numero} · fusión imagen + texto: <strong className="text-slate-800">{pct(p.fusion.acc)}</strong> de
            accuracy y F1 <strong className="text-slate-800">{dec(p.fusion.f1)}</strong> en {""}
            981 productos de prueba.
          </p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tarjetas.map(({ titulo, icono: Icono, estado, valor, meta, nota, avance }) => (
          <div key={titulo} className={cn("flex flex-col gap-3 rounded-2xl border bg-white p-4 shadow-sm", ESTILO[estado].caja)}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <span className="rounded-lg bg-slate-100 p-1.5">
                  <Icono className="h-4 w-4 text-slate-700" />
                </span>
                {titulo}
              </span>
              <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", ESTILO[estado].insignia)}>
                {estado === "cumple" ? <CheckCircle2 className="h-3 w-3" /> : <CircleAlert className="h-3 w-3" />}
                {ESTILO[estado].texto}
              </span>
            </div>
            <p className="text-3xl font-bold tracking-tight text-slate-900">{valor}</p>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={cn(
                  "h-full rounded-full",
                  estado === "cumple" ? "bg-emerald-500" : estado === "parcial" ? "bg-amber-500" : "bg-red-400",
                )}
                style={{ width: `${Math.min(100, Math.round(avance * 100))}%` }}
              />
            </div>
            <div className="text-xs text-slate-500">
              <p className="font-medium text-slate-600">{meta}</p>
              <p className="mt-0.5">{nota}</p>
            </div>
          </div>
        ))}
      </div>
      <EvolucionIteraciones />
    </section>
  );
}

const SERIES = [
  { clave: "fusion", nombre: "Fusión (F1)", color: "#4f46e5" },
  { clave: "beto", nombre: "Texto: BETO → E5 (F1)", color: "#0ea5e9" },
  { clave: "tfidf", nombre: "TF-IDF (F1)", color: "#94a3b8" },
  { clave: "imagen", nombre: "Imagen (F1)", color: "#f59e0b" },
] as const;

function EvolucionIteraciones() {
  const ancho = 640;
  const alto = 240;
  const margen = { izq: 36, der: 16, arr: 14, aba: 30 };
  const minY = 0.3;
  const x = (i: number) => margen.izq + (i * (ancho - margen.izq - margen.der)) / (ITERACIONES.length - 1);
  const y = (v: number) => margen.arr + ((1 - v) * (alto - margen.arr - margen.aba)) / (1 - minY);
  const metas = [
    { valor: 0.85, texto: "Meta OE2 · 0,85" },
    { valor: 0.75, texto: "Meta OE1 · F1 0,75" },
  ];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold text-slate-900">Evolución por iteración (F1-macro en prueba)</p>
        <div className="flex flex-wrap gap-3">
          {SERIES.map((s) => (
            <span key={s.clave} className="flex items-center gap-1.5 text-xs text-slate-600">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
              {s.nombre}
            </span>
          ))}
        </div>
      </div>
      <svg viewBox={`0 0 ${ancho} ${alto}`} className="w-full" role="img" aria-label="Gráfico de F1-macro por iteración">
        {[0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((v) => (
          <g key={v}>
            <line x1={margen.izq} x2={ancho - margen.der} y1={y(v)} y2={y(v)} className="stroke-slate-100" />
            <text x={margen.izq - 6} y={y(v) + 3} textAnchor="end" className="fill-slate-400 text-[9px]">
              {v.toFixed(1).replace(".", ",")}
            </text>
          </g>
        ))}
        {metas.map((m) => (
          <g key={m.texto}>
            <line x1={margen.izq} x2={ancho - margen.der} y1={y(m.valor)} y2={y(m.valor)} stroke="#ef4444" strokeDasharray="4 4" strokeOpacity="0.5" />
            <text x={ancho - margen.der} y={y(m.valor) - 4} textAnchor="end" className="fill-red-400 text-[9px]">
              {m.texto}
            </text>
          </g>
        ))}
        {ITERACIONES.map((it, i) => (
          <g key={it.numero}>
            {it.enProduccion && (
              <rect x={x(i) - 22} y={margen.arr} width={44} height={alto - margen.arr - margen.aba} rx={8} className="fill-indigo-50" />
            )}
            <text x={x(i)} y={alto - 12} textAnchor="middle" className={cn("text-[10px]", it.enProduccion ? "fill-indigo-700 font-semibold" : "fill-slate-500")}>
              {it.nombre}
              {it.enProduccion ? " ★" : it.noPublicada ? " *" : ""}
            </text>
          </g>
        ))}
        {SERIES.map((s) => (
          <g key={s.clave}>
            <polyline
              fill="none"
              stroke={s.color}
              strokeWidth={s.clave === "fusion" ? 3 : 2}
              strokeLinejoin="round"
              points={ITERACIONES.map((it, i) => `${x(i)},${y(it[s.clave].f1)}`).join(" ")}
            />
            {ITERACIONES.map((it, i) => (
              <circle key={it.numero} cx={x(i)} cy={y(it[s.clave].f1)} r={s.clave === "fusion" ? 4 : 3} fill={s.color}>
                <title>{`${s.nombre}, ${it.nombre}: ${dec(it[s.clave].f1)}`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <p className="mt-2 text-xs text-slate-500">
        ★ En producción. * Iteración 6 entrenada pero no publicada: no mejoró a la 5 en validación. Las metas se
        comparan con el conjunto de prueba (981 productos).
      </p>
    </div>
  );
}
