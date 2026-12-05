"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { cn } from "@/lib/utils";
import { responderReclamacionAction } from "@/app/admin/(protected)/reclamaciones/actions";

export interface ReclamacionVista {
  id: string;
  codigo: string;
  fecha: string;
  fechaLimite: string;
  diasRestantes: number | null;
  estado: "pendiente" | "respondido";
  tipo: "reclamo" | "queja";
  nombre: string;
  documento: string;
  email: string;
  telefono: string | null;
  domicilio: string;
  apoderado: string | null;
  bien: string;
  pedidoCodigo: string | null;
  monto: number | null;
  detalle: string;
  pedidoConsumidor: string;
  respuesta: string | null;
  respondidoEn: string | null;
  respondidoPor: string | null;
}

function Plazo({ dias }: { dias: number | null }) {
  if (dias === null) return null;
  const color = dias < 0 ? "bg-red-100 text-red-700" : dias <= 3 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700";
  const texto = dias < 0 ? `Vencida hace ${-dias} día${dias === -1 ? "" : "s"} hábil${dias === -1 ? "" : "es"}` : dias === 0 ? "Vence hoy" : `Quedan ${dias} día${dias === 1 ? "" : "s"} hábil${dias === 1 ? "" : "es"}`;
  return <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", color)}>{texto}</span>;
}

function Tarjeta({ r, correoEmpresa }: { r: ReclamacionVista; correoEmpresa: string }) {
  const router = useRouter();
  const [respuesta, setRespuesta] = useState("");
  const [guardando, setGuardando] = useState(false);

  async function responder() {
    setGuardando(true);
    const resultado = await responderReclamacionAction(r.id, respuesta);
    setGuardando(false);
    if (!resultado.success) {
      toast.error(resultado.error ?? "No se pudo guardar la respuesta.");
      return;
    }
    toast.success(`Respuesta registrada para ${r.codigo}. Envíala al correo del cliente.`);
    router.refresh();
  }

  const asunto = encodeURIComponent(`Respuesta a su ${r.tipo} ${r.codigo} - NovaStore`);
  const cuerpo = encodeURIComponent(`Estimado(a) ${r.nombre}:\n\n${r.respuesta ?? respuesta}\n\nAtentamente,\nNovaStore`);
  const mailto = `mailto:${r.email}?subject=${asunto}&body=${cuerpo}`;

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-5">
      <header className="flex flex-wrap items-center gap-2">
        <p className="font-semibold text-slate-900">{r.codigo}</p>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize text-slate-700">{r.tipo}</span>
        {r.estado === "pendiente" ? <Plazo dias={r.diasRestantes} /> : (
          <span className="rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-700">Respondida</span>
        )}
        <span className="ml-auto text-xs text-slate-500">Registrada el {r.fecha} · límite {r.fechaLimite}</span>
      </header>

      <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-slate-500">Consumidor</dt><dd className="text-slate-900">{r.nombre} · {r.documento}</dd></div>
        <div><dt className="text-xs text-slate-500">Contacto</dt><dd className="text-slate-900">{r.email}{r.telefono ? ` · ${r.telefono}` : ""}</dd></div>
        <div><dt className="text-xs text-slate-500">Domicilio</dt><dd className="text-slate-900">{r.domicilio}</dd></div>
        {r.apoderado && <div><dt className="text-xs text-slate-500">Apoderado (menor de edad)</dt><dd className="text-slate-900">{r.apoderado}</dd></div>}
        <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Bien contratado</dt><dd className="text-slate-900">{r.bien}{r.pedidoCodigo ? ` · Pedido ${r.pedidoCodigo}` : ""}{r.monto !== null ? ` · S/ ${r.monto.toFixed(2)}` : ""}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Detalle</dt><dd className="whitespace-pre-wrap text-slate-900">{r.detalle}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Pedido del consumidor</dt><dd className="whitespace-pre-wrap text-slate-900">{r.pedidoConsumidor}</dd></div>
      </dl>

      {r.estado === "respondido" ? (
        <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm">
          <p className="text-xs text-slate-500">Respuesta del proveedor · {r.respondidoEn}{r.respondidoPor ? ` · ${r.respondidoPor}` : ""}</p>
          <p className="mt-1 whitespace-pre-wrap text-slate-900">{r.respuesta}</p>
          <a href={mailto} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline">
            <Mail className="h-4 w-4" /> Abrir correo para enviar la respuesta
          </a>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-2">
          <label htmlFor={`respuesta-${r.id}`} className="text-xs font-medium text-slate-700">
            Observaciones y acciones adoptadas por el proveedor
          </label>
          <Textarea id={`respuesta-${r.id}`} value={respuesta} onChange={(e) => setRespuesta(e.target.value)} maxLength={3000} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={responder} disabled={guardando || respuesta.trim().length < 10}>
              {guardando ? "Guardando..." : "Registrar respuesta"}
            </Button>
            <p className="text-xs text-slate-500">
              Luego envíala al cliente desde {correoEmpresa || "el correo de atención de la empresa"}.
            </p>
          </div>
        </div>
      )}
    </article>
  );
}

export function ReclamacionesPanel({ reclamaciones, correoEmpresa }: { reclamaciones: ReclamacionVista[]; correoEmpresa: string }) {
  if (reclamaciones.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
        Todavía no hay hojas de reclamación registradas.
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {reclamaciones.map((r) => <Tarjeta key={r.id} r={r} correoEmpresa={correoEmpresa} />)}
    </div>
  );
}
