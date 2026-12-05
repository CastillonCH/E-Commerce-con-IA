import { listarReclamaciones } from "@/lib/data/reclamaciones-repo";
import { diasHabilesRestantes, formatoFecha } from "@/lib/dias-habiles";
import { EMPRESA } from "@/lib/empresa";
import { ReclamacionesPanel, type ReclamacionVista } from "@/components/admin/ReclamacionesPanel";

export const dynamic = "force-dynamic";

export default async function ReclamacionesPage() {
  const reclamaciones = await listarReclamaciones();
  const vista: ReclamacionVista[] = reclamaciones.map((r) => ({
    id: r.id,
    codigo: r.codigo,
    fecha: new Date(r.creadoEn).toLocaleString("es-PE", { timeZone: "America/Lima" }),
    fechaLimite: formatoFecha(r.fechaLimite),
    diasRestantes: r.estado === "pendiente" ? diasHabilesRestantes(r.fechaLimite) : null,
    estado: r.estado,
    tipo: r.tipo,
    nombre: r.nombre,
    documento: `${r.tipoDocumento} ${r.numeroDocumento}`,
    email: r.email,
    telefono: r.telefono ?? null,
    domicilio: r.domicilio,
    apoderado: r.menorDeEdad ? (r.apoderadoNombre ?? null) : null,
    bien: `${r.tipoBien === "producto" ? "Producto" : "Servicio"}: ${r.descripcionBien}`,
    pedidoCodigo: r.pedidoCodigo ?? null,
    monto: r.montoReclamado ?? null,
    detalle: r.detalle,
    pedidoConsumidor: r.pedidoConsumidor,
    respuesta: r.respuesta,
    respondidoEn: r.respondidoEn ? new Date(r.respondidoEn).toLocaleString("es-PE", { timeZone: "America/Lima" }) : null,
    respondidoPor: r.respondidoPor,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Libro de Reclamaciones</h1>
        <p className="mt-1 text-sm text-slate-500">
          Hojas registradas por los clientes en la tienda. La ley exige responder cada reclamo o queja en
          un plazo no mayor a 15 días hábiles improrrogables, por el medio que eligió el consumidor
          (correo electrónico). Las que vencen antes aparecen primero.
        </p>
      </div>
      <ReclamacionesPanel reclamaciones={vista} correoEmpresa={EMPRESA.correoAtencion} />
    </div>
  );
}
