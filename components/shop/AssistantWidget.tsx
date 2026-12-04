"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Bot,
  Camera,
  Gift,
  Headset,
  MessageCircle,
  Package,
  RotateCcw,
  SendHorizontal,
  Sparkles,
  Truck,
  X,
  type LucideIcon,
} from "lucide-react";
import { APP_CONFIG } from "@/lib/config";
import { cn, formatCurrency } from "@/lib/utils";
import { ProductImage } from "@/components/ui/ProductImage";
import type { RespuestaAsistente } from "@/app/api/asistente/route";

// Chatbot de la tienda: escribe en lenguaje natural o manda una foto; las
// respuestas vienen de /api/asistente (catálogo, pedidos y la IA de
// clasificación). Para algo que necesita una persona, deriva a WhatsApp.

interface Mensaje extends Partial<RespuestaAsistente> {
  id: number;
  de: "bot" | "yo";
  texto: string;
  foto?: string;
}

const ATAJOS: { etiqueta: string; icono: LucideIcon; mensaje?: string; foto?: true }[] = [
  { etiqueta: "Ofertas", icono: Gift, mensaje: "Quiero ver las ofertas" },
  { etiqueta: "Mi pedido", icono: Package, mensaje: "¿Dónde está mi pedido?" },
  { etiqueta: "Envíos", icono: Truck, mensaje: "¿Cómo son los envíos?" },
  { etiqueta: "Devoluciones", icono: RotateCcw, mensaje: "¿Cómo hago una devolución?" },
  { etiqueta: "Buscar por foto", icono: Camera, foto: true },
  { etiqueta: "Asesor", icono: Headset, mensaje: "Quiero hablar con un asesor" },
];

const BIENVENIDA: Mensaje = {
  id: 0,
  de: "bot",
  texto: `¡Hola! 👋 Soy el asistente de ${APP_CONFIG.storeName}. Escríbeme qué buscas, pregúntame por tu pedido o mándame una foto y nuestra IA te dice qué producto es.`,
};

function whatsappHref(texto = "Hola, quiero hablar con un asesor.") {
  return `https://wa.me/${APP_CONFIG.whatsappNumber}?text=${encodeURIComponent(texto)}`;
}

export function AssistantWidget() {
  const [open, setOpen] = useState(false);
  const [showTeaser, setShowTeaser] = useState(false);
  const [mensajes, setMensajes] = useState<Mensaje[]>([BIENVENIDA]);
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(false);
  const toggleButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fotoRef = useRef<HTMLInputElement>(null);
  const finRef = useRef<HTMLDivElement>(null);
  const siguienteId = useRef(1);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [mensajes, pensando]);

  useEffect(() => {
    if (open) return;
    let hideTimer: ReturnType<typeof setTimeout>;
    let repeatTimer: ReturnType<typeof setInterval>;
    const mostrar = () => {
      setShowTeaser(true);
      hideTimer = setTimeout(() => setShowTeaser(false), 8000);
    };
    const firstTimer = setTimeout(() => {
      mostrar();
      repeatTimer = setInterval(mostrar, 45000);
    }, 4000);
    return () => {
      clearTimeout(firstTimer);
      clearTimeout(hideTimer);
      clearInterval(repeatTimer);
    };
  }, [open]);

  function cerrar() {
    setOpen(false);
    toggleButtonRef.current?.focus();
  }

  async function enviar(mensaje: string, foto?: File) {
    if (pensando || (!mensaje.trim() && !foto)) return;
    const propio: Mensaje = {
      id: siguienteId.current++,
      de: "yo",
      texto: mensaje.trim() || "📷 Foto enviada",
      foto: foto ? URL.createObjectURL(foto) : undefined,
    };
    setMensajes((m) => [...m, propio]);
    setTexto("");
    setPensando(true);
    try {
      let respuesta: Response;
      if (foto) {
        const datos = new FormData();
        datos.set("mensaje", mensaje);
        datos.set("foto", foto);
        respuesta = await fetch("/api/asistente", { method: "POST", body: datos });
      } else {
        respuesta = await fetch("/api/asistente", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mensaje }),
        });
      }
      const datos = (await respuesta.json()) as RespuestaAsistente;
      setMensajes((m) => [...m, { ...datos, id: siguienteId.current++, de: "bot", texto: datos.texto ?? "…" }]);
    } catch {
      setMensajes((m) => [
        ...m,
        { id: siguienteId.current++, de: "bot", texto: "Se cortó la conexión. Inténtalo de nuevo en un momento." },
      ]);
    } finally {
      setPensando(false);
    }
  }

  function alEnviar(evento: FormEvent) {
    evento.preventDefault();
    void enviar(texto);
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3">
      {!open && showTeaser && (
        <div className="flex w-64 animate-[pop-in_0.35s_ease-out] items-start gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl">
          <button type="button" onClick={() => setOpen(true)} className="flex-1 text-left text-sm text-slate-700">
            <span className="font-semibold text-slate-900">¿Buscas algo en especial?</span> Escríbeme o mándame una
            foto y te lo encuentro. 👋
          </button>
          <button
            type="button"
            onClick={() => setShowTeaser(false)}
            aria-label="Cerrar sugerencia"
            className="shrink-0 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={`Asistente virtual de ${APP_CONFIG.storeName}`}
          onKeyDown={(e) => e.key === "Escape" && cerrar()}
          className="flex h-[34rem] max-h-[calc(100vh-7rem)] w-[24rem] max-w-[calc(100vw-2.5rem)] origin-bottom-right animate-[pop-in_0.25s_ease-out] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
        >
          <div className="relative overflow-hidden bg-gradient-to-br from-brand to-indigo-600 px-4 py-3.5">
            <div className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full bg-[#fff]/10" />
            <div className="relative flex items-center justify-between">
              <div className="flex items-center gap-2.5 text-[#fff]">
                <div className="relative rounded-2xl bg-[#fff]/15 p-2">
                  <Bot className="h-5 w-5" />
                  <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-green-400 ring-2 ring-indigo-600" />
                </div>
                <div>
                  <p className="text-sm font-semibold leading-none">Asistente {APP_CONFIG.storeName}</p>
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-[#fff]/80">
                    <Sparkles className="h-3 w-3" /> Con IA de clasificación · en línea
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={cerrar}
                aria-label="Cerrar asistente"
                className="rounded-full p-1.5 text-[#fff]/80 hover:bg-[#fff]/10 hover:text-[#fff]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-1 flex-col gap-3 overflow-y-auto bg-slate-50 px-3 py-4" aria-live="polite">
            {mensajes.map((m) => (
              <Burbuja key={m.id} mensaje={m} />
            ))}
            {pensando && (
              <div className="flex items-center gap-1.5 self-start rounded-2xl rounded-bl-md border border-slate-200 bg-white px-3.5 py-3">
                <span className="sr-only">El asistente está escribiendo</span>
                {[0, 150, 300].map((d) => (
                  <span
                    key={d}
                    style={{ animationDelay: `${d}ms` }}
                    className="h-2 w-2 animate-bounce rounded-full bg-slate-400"
                  />
                ))}
              </div>
            )}
            <div ref={finRef} />
          </div>

          <div className="flex gap-1.5 overflow-x-auto border-t border-slate-200 bg-white px-3 py-2 [scrollbar-width:none]">
            {ATAJOS.map(({ etiqueta, icono: Icono, mensaje, foto }) => (
              <button
                key={etiqueta}
                type="button"
                disabled={pensando}
                onClick={() => (foto ? fotoRef.current?.click() : void enviar(mensaje!))}
                className="flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-brand hover:text-brand disabled:opacity-50"
              >
                <Icono className="h-3.5 w-3.5" />
                {etiqueta}
              </button>
            ))}
          </div>

          <form onSubmit={alEnviar} className="flex items-center gap-2 border-t border-slate-200 bg-white p-3">
            <input
              ref={fotoRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const archivo = e.target.files?.[0];
                if (archivo) void enviar(texto, archivo);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fotoRef.current?.click()}
              disabled={pensando}
              aria-label="Enviar una foto"
              className="rounded-full p-2.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-brand disabled:opacity-50"
            >
              <Camera className="h-5 w-5" />
            </button>
            <label htmlFor="asistente-mensaje" className="sr-only">
              Escribe tu mensaje
            </label>
            <input
              id="asistente-mensaje"
              ref={inputRef}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              maxLength={500}
              placeholder="Escribe tu mensaje…"
              autoComplete="off"
              className="min-w-0 flex-1 rounded-full bg-slate-100 px-4 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-brand"
            />
            <button
              type="submit"
              disabled={pensando || !texto.trim()}
              aria-label="Enviar mensaje"
              className="rounded-full bg-brand p-2.5 text-[#fff] transition-colors hover:bg-brand-hover disabled:opacity-40"
            >
              <SendHorizontal className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}

      <button
        type="button"
        ref={toggleButtonRef}
        onClick={() => {
          setOpen((v) => !v);
          setShowTeaser(false);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={open ? "Cerrar asistente virtual" : "Abrir asistente virtual"}
        className="relative flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-brand to-indigo-600 text-[#fff] shadow-lg shadow-indigo-500/30 transition-transform hover:scale-105"
      >
        {open ? (
          <X className="h-6 w-6" />
        ) : (
          <>
            <Bot className="h-6 w-6" />
            <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
              <span className="relative inline-flex h-4 w-4 rounded-full bg-green-500 ring-2 ring-white" />
            </span>
          </>
        )}
      </button>
    </div>
  );
}

function Burbuja({ mensaje }: { mensaje: Mensaje }) {
  const mio = mensaje.de === "yo";
  return (
    <div className={cn("flex max-w-[88%] animate-[fade-up_0.25s_ease-out] flex-col gap-2", mio ? "self-end items-end" : "self-start")}>
      {mensaje.foto && (
        // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:) de la foto que mandó el cliente
        <img src={mensaje.foto} alt="Foto enviada" className="h-28 w-28 rounded-2xl object-cover shadow-sm" />
      )}
      <p
        className={cn(
          "whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
          mio
            ? "rounded-br-md bg-brand text-[#fff]"
            : "rounded-bl-md border border-slate-200 bg-white text-slate-800",
        )}
      >
        {mensaje.texto}
      </p>

      {mensaje.ia && (
        <div className="w-full rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2">
          <div className="flex items-center justify-between text-xs font-semibold text-indigo-700">
            <span className="flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5" /> {mensaje.ia.categoria}
            </span>
            <span>{Math.round(mensaje.ia.confianza * 100)} %</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-indigo-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-brand to-indigo-500"
              style={{ width: `${Math.round(mensaje.ia.confianza * 100)}%` }}
            />
          </div>
        </div>
      )}

      {mensaje.productos && mensaje.productos.length > 0 && (
        <div className="grid w-full grid-cols-2 gap-2">
          {mensaje.productos.map((p) => (
            <Link
              key={p.id}
              href={`/productos/${p.id}`}
              className="group overflow-hidden rounded-xl border border-slate-200 bg-white transition-shadow hover:shadow-md"
            >
              <div className="relative aspect-square overflow-hidden bg-slate-100">
                <ProductImage
                  src={p.imagen}
                  alt={p.nombre}
                  fill
                  sizes="160px"
                  className="object-cover transition-transform duration-300 group-hover:scale-105"
                />
              </div>
              <div className="p-2">
                <p className="line-clamp-2 text-xs font-medium text-slate-800">{p.nombre}</p>
                <p className="mt-0.5 text-xs font-bold text-brand">{formatCurrency(p.precio)}</p>
              </div>
            </Link>
          ))}
        </div>
      )}

      {mensaje.acciones && mensaje.acciones.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {mensaje.acciones.map((a) =>
            a.href === "whatsapp" ? (
              <a
                key={a.etiqueta}
                href={whatsappHref()}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 rounded-full bg-green-700 px-3 py-1.5 text-xs font-semibold text-[#fff] hover:bg-green-800"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {a.etiqueta}
              </a>
            ) : (
              <Link
                key={a.etiqueta}
                href={a.href}
                className="rounded-full border border-brand px-3 py-1.5 text-xs font-semibold text-brand hover:bg-blue-50"
              >
                {a.etiqueta}
              </Link>
            ),
          )}
        </div>
      )}
    </div>
  );
}
