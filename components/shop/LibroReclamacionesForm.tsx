"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Printer } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Input";
import { registrarReclamoAction, type ResultadoReclamo } from "@/app/(shop)/libro-de-reclamaciones/actions";

interface Props {
  inicial?: { nombre: string; email: string };
  empresa: { razonSocial: string; ruc: string; domicilio: string };
}

const SECCION = "rounded-xl border border-slate-200 bg-white p-5";
const TITULO = "mb-4 text-sm font-semibold uppercase tracking-wide text-slate-700";

export function LibroReclamacionesForm({ inicial, empresa }: Props) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoReclamo | null>(null);
  const [menor, setMenor] = useState(false);
  const [resumen, setResumen] = useState<Record<string, string>>({});

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setEnviando(true);
    setError(null);
    const datos = new FormData(evento.currentTarget);
    const texto = (k: string) => String(datos.get(k) ?? "");
    const entrada = {
      nombre: texto("nombre"),
      tipoDocumento: texto("tipoDocumento"),
      numeroDocumento: texto("numeroDocumento"),
      domicilio: texto("domicilio"),
      telefono: texto("telefono"),
      email: texto("email"),
      menorDeEdad: menor,
      apoderadoNombre: texto("apoderadoNombre"),
      tipoBien: texto("tipoBien"),
      pedidoCodigo: texto("pedidoCodigo"),
      montoReclamado: texto("montoReclamado"),
      descripcionBien: texto("descripcionBien"),
      tipo: texto("tipo"),
      detalle: texto("detalle"),
      pedidoConsumidor: texto("pedidoConsumidor"),
      aceptaDeclaracion: datos.get("aceptaDeclaracion") === "on",
    };
    const respuesta = await registrarReclamoAction(entrada);
    setEnviando(false);
    if (!respuesta.success) {
      setError(respuesta.error ?? "No se pudo registrar la hoja.");
      return;
    }
    setResumen({
      nombre: entrada.nombre,
      documento: `${entrada.tipoDocumento} ${entrada.numeroDocumento}`,
      email: entrada.email,
      tipo: entrada.tipo === "reclamo" ? "Reclamo" : "Queja",
      bien: `${entrada.tipoBien === "producto" ? "Producto" : "Servicio"}: ${entrada.descripcionBien}`,
      detalle: entrada.detalle,
      pedido: entrada.pedidoConsumidor,
    });
    setResultado(respuesta);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (resultado?.success) {
    return (
      <div className="mt-6 rounded-xl border border-green-200 bg-green-50 p-6 print:border-0 print:bg-white">
        <div className="flex items-center gap-2 text-green-800">
          <CheckCircle2 className="h-5 w-5" />
          <p className="font-semibold">Hoja de reclamación registrada</p>
        </div>
        <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-xs text-slate-500">Número</dt><dd className="text-lg font-bold text-slate-900">{resultado.codigo}</dd></div>
          <div><dt className="text-xs text-slate-500">Fecha</dt><dd className="font-medium text-slate-900">{resultado.fecha}</dd></div>
          <div><dt className="text-xs text-slate-500">Proveedor</dt><dd className="text-slate-900">{empresa.razonSocial} · RUC {empresa.ruc}</dd></div>
          <div><dt className="text-xs text-slate-500">Respuesta a más tardar</dt><dd className="font-medium text-slate-900">{resultado.fechaLimite}</dd></div>
          <div><dt className="text-xs text-slate-500">Consumidor</dt><dd className="text-slate-900">{resumen.nombre} · {resumen.documento}</dd></div>
          <div><dt className="text-xs text-slate-500">Tipo</dt><dd className="text-slate-900">{resumen.tipo}</dd></div>
          <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Bien contratado</dt><dd className="text-slate-900">{resumen.bien}</dd></div>
          <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Detalle</dt><dd className="whitespace-pre-wrap text-slate-900">{resumen.detalle}</dd></div>
          <div className="sm:col-span-2"><dt className="text-xs text-slate-500">Pedido del consumidor</dt><dd className="whitespace-pre-wrap text-slate-900">{resumen.pedido}</dd></div>
        </dl>
        <p className="mt-4 text-sm text-slate-600">
          Guarda este número. Te responderemos al correo <strong>{resumen.email}</strong> en un plazo no mayor a
          quince (15) días hábiles.
        </p>
        <Button type="button" variant="outline" className="mt-4 print:hidden" onClick={() => window.print()}>
          <Printer className="h-4 w-4" /> Imprimir o guardar como PDF
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={enviar} className="mt-6 flex flex-col gap-5">
      <fieldset className={SECCION}>
        <legend className={TITULO}>1. Identificación del consumidor reclamante</legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="nombre">Nombre completo</Label>
            <Input id="nombre" name="nombre" required maxLength={120} defaultValue={inicial?.nombre} autoComplete="name" />
          </div>
          <div>
            <Label htmlFor="tipoDocumento">Tipo de documento</Label>
            <Select id="tipoDocumento" name="tipoDocumento" defaultValue="DNI">
              <option value="DNI">DNI</option>
              <option value="CE">Carné de extranjería</option>
              <option value="PASAPORTE">Pasaporte</option>
              <option value="RUC">RUC</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="numeroDocumento">Número de documento</Label>
            <Input id="numeroDocumento" name="numeroDocumento" required maxLength={20} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="domicilio">Domicilio</Label>
            <Input id="domicilio" name="domicilio" required maxLength={200} autoComplete="street-address" />
          </div>
          <div>
            <Label htmlFor="telefono">Teléfono (opcional)</Label>
            <Input id="telefono" name="telefono" maxLength={20} autoComplete="tel" />
          </div>
          <div>
            <Label htmlFor="email">Correo electrónico</Label>
            <Input id="email" name="email" type="email" required maxLength={254} defaultValue={inicial?.email} autoComplete="email" />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
            <input type="checkbox" checked={menor} onChange={(e) => setMenor(e.target.checked)} className="h-4 w-4" />
            Soy menor de edad
          </label>
          {menor && (
            <div className="sm:col-span-2">
              <Label htmlFor="apoderadoNombre">Nombre del padre, madre o apoderado</Label>
              <Input id="apoderadoNombre" name="apoderadoNombre" required maxLength={120} />
            </div>
          )}
        </div>
      </fieldset>

      <fieldset className={SECCION}>
        <legend className={TITULO}>2. Identificación del bien contratado</legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="tipoBien">Tipo</Label>
            <Select id="tipoBien" name="tipoBien" defaultValue="producto">
              <option value="producto">Producto</option>
              <option value="servicio">Servicio</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="pedidoCodigo">N.º de pedido (opcional)</Label>
            <Input id="pedidoCodigo" name="pedidoCodigo" maxLength={20} placeholder="PED-10000001" />
          </div>
          <div>
            <Label htmlFor="montoReclamado">Monto reclamado S/ (opcional)</Label>
            <Input id="montoReclamado" name="montoReclamado" type="number" min={0} step="0.01" />
          </div>
          <div className="sm:col-span-3">
            <Label htmlFor="descripcionBien">Descripción del producto o servicio</Label>
            <Input id="descripcionBien" name="descripcionBien" required maxLength={300} />
          </div>
        </div>
      </fieldset>

      <fieldset className={SECCION}>
        <legend className={TITULO}>3. Detalle de la reclamación y pedido del consumidor</legend>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-6 text-sm text-slate-700">
            <label className="flex items-center gap-2">
              <input type="radio" name="tipo" value="reclamo" defaultChecked className="h-4 w-4" /> Reclamo
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="tipo" value="queja" className="h-4 w-4" /> Queja
            </label>
          </div>
          <div>
            <Label htmlFor="detalle">Detalle</Label>
            <Textarea id="detalle" name="detalle" required minLength={10} maxLength={3000} />
          </div>
          <div>
            <Label htmlFor="pedidoConsumidor">Pedido del consumidor (qué solicitas)</Label>
            <Textarea id="pedidoConsumidor" name="pedidoConsumidor" required minLength={5} maxLength={1500} className="min-h-20" />
          </div>
        </div>
      </fieldset>

      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" name="aceptaDeclaracion" required className="mt-0.5 h-4 w-4" />
        Declaro que la información es verdadera. Mis datos se usarán solo para atender esta hoja, según la{" "}
        <a href="/privacidad" className="font-medium text-brand underline underline-offset-2">Política de privacidad</a>.
      </label>

      {error && (
        <div className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      <Button type="submit" disabled={enviando} className="self-start">
        {enviando ? "Enviando..." : "Enviar hoja de reclamación"}
      </Button>
    </form>
  );
}
