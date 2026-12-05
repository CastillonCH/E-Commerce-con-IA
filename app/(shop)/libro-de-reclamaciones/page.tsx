import type { Metadata } from "next";
import { BookOpen } from "lucide-react";
import { getSession } from "@/lib/auth";
import { EMPRESA, datoEmpresa } from "@/lib/empresa";
import { LibroReclamacionesForm } from "@/components/shop/LibroReclamacionesForm";

export const metadata: Metadata = {
  title: "Libro de Reclamaciones",
  description: "Libro de Reclamaciones virtual de NovaStore conforme al Código de Protección y Defensa del Consumidor.",
};

export default async function LibroDeReclamacionesPage() {
  const session = await getSession();
  const esCliente = session?.role === "CLIENT";

  return (
    <div className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6">
      <div className="flex items-center gap-3">
        <BookOpen className="h-7 w-7 text-brand" />
        <h1 className="text-2xl font-semibold text-slate-900">Libro de Reclamaciones</h1>
      </div>
      <p className="mt-2 text-sm text-slate-500">
        Conforme a lo establecido en el Código de Protección y Defensa del Consumidor (Ley N.º 29571),
        este establecimiento cuenta con un Libro de Reclamaciones virtual a tu disposición.
      </p>

      <dl className="mt-6 grid grid-cols-1 gap-x-6 gap-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-slate-500">Razón social</dt><dd className="font-medium text-slate-900">{EMPRESA.razonSocial}</dd></div>
        <div><dt className="text-xs text-slate-500">RUC</dt><dd className="font-medium text-slate-900">{datoEmpresa(EMPRESA.ruc)}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Domicilio</dt><dd className="font-medium text-slate-900">{datoEmpresa(EMPRESA.domicilio)}</dd></div>
      </dl>

      <LibroReclamacionesForm
        inicial={esCliente ? { nombre: session.name, email: session.email } : undefined}
        empresa={{ razonSocial: EMPRESA.razonSocial, ruc: datoEmpresa(EMPRESA.ruc), domicilio: datoEmpresa(EMPRESA.domicilio) }}
      />

      <div className="mt-8 space-y-2 text-xs text-slate-500">
        <p>
          <strong>Reclamo:</strong> disconformidad relacionada con los productos o servicios.{" "}
          <strong>Queja:</strong> disconformidad no relacionada con los productos o servicios, o malestar o
          descontento respecto a la atención al público.
        </p>
        <p>
          La formulación del reclamo no impide acudir a otras vías de solución de controversias ni es requisito
          previo para interponer una denuncia ante el INDECOPI.
        </p>
        <p>
          El proveedor deberá dar respuesta al reclamo o queja en un plazo no mayor a quince (15) días hábiles
          improrrogables, por el medio que elijas (correo electrónico).
        </p>
      </div>
    </div>
  );
}
