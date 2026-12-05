import type { ReactNode } from "react";

/** Contenedor común de Términos y Política de Privacidad. */
export function DocumentoLegal({ titulo, version, children }: { titulo: string; version: string; children: ReactNode }) {
  return (
    <article className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6">
      <h1 className="text-2xl font-semibold text-slate-900">{titulo}</h1>
      <p className="mt-1 text-xs text-slate-500">Última actualización: {version}</p>
      <div className="mt-8 flex flex-col gap-6 text-sm leading-relaxed text-slate-700 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-slate-900 [&_li]:ml-5 [&_li]:list-disc [&_a]:font-medium [&_a]:text-brand [&_a]:underline [&_a]:underline-offset-2">
        {children}
      </div>
    </article>
  );
}
