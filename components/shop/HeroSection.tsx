import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Sparkles } from "lucide-react";

export function HeroSection() {
  return (
    <section className="relative overflow-hidden bg-gradient-to-br from-blue-50 via-white to-indigo-50">
      <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-indigo-200/40 blur-3xl dark:bg-indigo-500/10" />
      <div className="pointer-events-none absolute -bottom-32 right-1/3 h-80 w-80 rounded-full bg-blue-200/40 blur-3xl dark:bg-blue-500/5" />
      <div className="relative mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-2 lg:py-24">
        <div className="flex flex-col items-start gap-3">
          <p className="inline-flex animate-[fade-up_0.5s_ease-out_backwards] items-center gap-1.5 rounded-full border border-indigo-200 bg-white/80 px-3 py-1 text-xs font-semibold text-indigo-700 shadow-sm backdrop-blur">
            <Sparkles className="h-3.5 w-3.5" />
            Catálogo organizado automáticamente por IA
          </p>
          <h1 className="animate-[fade-up_0.5s_ease-out_0.08s_backwards] max-w-xl text-4xl font-extrabold leading-[1.05] tracking-tight text-slate-900 sm:text-5xl lg:text-6xl">
            Todo lo que buscas,
            <span className="mt-1 flex items-center gap-2 bg-gradient-to-r from-brand to-indigo-500 bg-clip-text text-transparent">
              en un solo lugar
              <Sparkles className="h-8 w-8 text-indigo-500 sm:h-10 sm:w-10" />
            </span>
          </h1>
          <p className="animate-[fade-up_0.5s_ease-out_0.16s_backwards] max-w-md text-base text-slate-600 sm:text-lg">
            Miles de productos organizados automáticamente por nuestro motor de
            IA. Envío rápido, pago seguro y un asistente virtual listo para
            ayudarte 24/7.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-5 animate-[fade-up_0.5s_ease-out_0.24s_backwards]">
            <Link
              href="#catalogo"
              className="text-sm font-semibold text-slate-900 underline decoration-slate-300 underline-offset-4 transition-colors hover:decoration-slate-900"
            >
              Conoce más
            </Link>
            <Link
              href="/productos"
              className="flex items-center gap-2 rounded-full bg-gradient-to-r from-brand to-indigo-600 px-7 py-3 text-sm font-semibold text-[#fff] shadow-lg shadow-indigo-500/25 transition-all hover:-translate-y-0.5 hover:shadow-xl"
            >
              Comprar
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-md animate-[fade-up_0.6s_ease-out_0.1s_backwards] lg:max-w-lg">
          <div className="absolute inset-8 -z-10 rounded-full bg-gradient-to-br from-blue-100 to-orange-50 blur-2xl dark:from-indigo-500/15 dark:to-transparent" />
          <div className="relative aspect-square animate-[float_5s_ease-in-out_infinite]">
            <div className="relative h-full w-full overflow-hidden rounded-full bg-slate-100 shadow-2xl">
              <Image
                src="https://images.unsplash.com/photo-1505740420928-5e560c06d30e?q=80&w=1000&auto=format&fit=crop"
                alt="Producto destacado"
                fill
                sizes="(min-width: 1024px) 40vw, 90vw"
                className="object-cover"
                priority
              />
            </div>
          </div>
          <div className="absolute -bottom-2 -left-2 animate-[pop-in_0.4s_ease-out_0.5s_backwards] rounded-2xl bg-white px-4 py-3 shadow-xl ring-1 ring-slate-100">
            <p className="text-xs font-medium text-slate-500">Hasta</p>
            <p className="text-2xl font-extrabold text-brand">40% OFF</p>
          </div>
        </div>
      </div>
    </section>
  );
}
