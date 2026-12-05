import { AlertTriangle, ShieldAlert, ShieldCheck, ShieldX } from "lucide-react";
import {
  UMBRAL_ALERTA,
  alertasActivas,
  listarEventos,
  resumenUltimas24h,
  type Portal,
  type ResultadoEvento,
} from "@/lib/auditoria";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ETIQUETA_TIPO: Record<string, string> = {
  login: "Inicio de sesión",
  login_2fa: "Código de doble factor",
  login_bloqueado: "Bloqueo por intentos",
  captcha: "Verificación anti-robot",
  "2fa_activado": "Doble factor activado",
  "2fa_restablecido": "Doble factor restablecido",
  codigos_respaldo_regenerados: "Códigos de respaldo nuevos",
  codigo_respaldo_usado: "Código de respaldo usado",
  password_cambiado: "Contraseña cambiada",
  registro: "Cuenta nueva",
  logout: "Cierre de sesión",
};

const ESTILO_RESULTADO: Record<ResultadoEvento, string> = {
  exito: "bg-emerald-50 text-emerald-700",
  fallo: "bg-red-50 text-red-700",
  bloqueo: "bg-red-100 text-red-800",
  info: "bg-slate-100 text-slate-700",
};

const ETIQUETA_RESULTADO: Record<ResultadoEvento, string> = {
  exito: "Éxito",
  fallo: "Fallo",
  bloqueo: "Bloqueo",
  info: "Info",
};

const fechaLima = (iso: string) => new Date(iso).toLocaleString("es-PE", { timeZone: "America/Lima" });

export default async function AuditoriaPage({
  searchParams,
}: {
  searchParams: Promise<{ resultado?: string; portal?: string; buscar?: string }>;
}) {
  const filtros = await searchParams;
  const resultado = ["exito", "fallo", "bloqueo", "info"].includes(filtros.resultado ?? "") ? (filtros.resultado as ResultadoEvento) : undefined;
  const portal = ["tienda", "panel"].includes(filtros.portal ?? "") ? (filtros.portal as Portal) : undefined;
  const buscar = filtros.buscar?.slice(0, 100) || undefined;

  const [eventos, alertas, resumen24] = await Promise.all([
    listarEventos({ resultado, portal, buscar, limite: 300 }),
    alertasActivas(),
    resumenUltimas24h(),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Auditoría de accesos</h1>
        <p className="mt-1 text-sm text-slate-500">
          Cada intento de ingreso a la tienda y al panel: quién, cuándo, desde qué IP y con qué resultado. El registro
          no se puede editar ni borrar. Nunca guarda contraseñas ni códigos.
        </p>
      </div>

      {alertas.length > 0 ? (
        <section className="rounded-xl border border-red-200 bg-red-50 p-4" aria-labelledby="titulo-alertas">
          <h2 id="titulo-alertas" className="flex items-center gap-2 font-semibold text-red-800">
            <AlertTriangle className="h-5 w-5" /> Posibles ataques en las últimas 24 horas
          </h2>
          <ul className="mt-2 flex flex-col gap-1 text-sm text-red-900">
            {alertas.map((a) => (
              <li key={`${a.campo}:${a.valor}`}>
                <strong>{a.fallos}</strong> intentos fallidos {a.campo === "ip" ? "desde la IP" : "contra la cuenta"}{" "}
                <code className="rounded bg-white/70 px-1">{a.valor}</code> · último: {fechaLima(a.ultimo)}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-red-800">
            Se alerta desde {UMBRAL_ALERTA.fallos} fallos. Si es una cuenta del personal, verifica con la persona y
            considera restablecer su contraseña. Las alertas también se envían al webhook configurado (si existe).
          </p>
        </section>
      ) : (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <ShieldCheck className="h-5 w-5" /> Sin ráfagas de intentos fallidos en las últimas 24 horas.
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { icono: ShieldCheck, etiqueta: "Ingresos correctos (24 h)", valor: resumen24.exitos, color: "text-emerald-600" },
          { icono: ShieldX, etiqueta: "Intentos fallidos (24 h)", valor: resumen24.fallos, color: "text-red-600" },
          { icono: ShieldAlert, etiqueta: "Bloqueos (24 h)", valor: resumen24.bloqueos, color: "text-red-800" },
        ].map(({ icono: Icono, etiqueta, valor, color }) => (
          <div key={etiqueta} className="rounded-xl border border-slate-200 bg-white p-4">
            <Icono className={cn("h-5 w-5", color)} />
            <p className="mt-2 text-2xl font-semibold text-slate-900">{valor}</p>
            <p className="text-xs text-slate-500">{etiqueta}</p>
          </div>
        ))}
      </div>

      <form className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4" method="get">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Resultado
          <select name="resultado" defaultValue={resultado ?? ""} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">Todos</option>
            <option value="fallo">Fallos</option>
            <option value="bloqueo">Bloqueos</option>
            <option value="exito">Éxitos</option>
            <option value="info">Info</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          Portal
          <select name="portal" defaultValue={portal ?? ""} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">Todos</option>
            <option value="panel">Panel (personal)</option>
            <option value="tienda">Tienda (clientes)</option>
          </select>
        </label>
        <label className="flex flex-1 flex-col gap-1 text-xs font-medium text-slate-600">
          Correo o IP
          <input name="buscar" defaultValue={buscar ?? ""} maxLength={100} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm" placeholder="admin@novastore.pe o 190.12…" />
        </label>
        <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Filtrar</button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Eventos de seguridad, del más reciente al más antiguo</caption>
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">Fecha</th>
              <th scope="col" className="px-4 py-3 font-medium">Evento</th>
              <th scope="col" className="px-4 py-3 font-medium">Resultado</th>
              <th scope="col" className="px-4 py-3 font-medium">Cuenta</th>
              <th scope="col" className="px-4 py-3 font-medium">IP</th>
              <th scope="col" className="px-4 py-3 font-medium">Portal</th>
            </tr>
          </thead>
          <tbody>
            {eventos.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No hay eventos con esos filtros.</td></tr>
            ) : (
              eventos.map((e) => (
                <tr key={e.id} className="border-b border-slate-100 last:border-0">
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-600">{fechaLima(e.fecha)}</td>
                  <td className="px-4 py-2.5 text-slate-800" title={e.userAgent ?? undefined}>{ETIQUETA_TIPO[e.tipo] ?? e.tipo}</td>
                  <td className="px-4 py-2.5">
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", ESTILO_RESULTADO[e.resultado])}>
                      {ETIQUETA_RESULTADO[e.resultado]}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{e.email ?? "—"}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{e.ip ?? "—"}</td>
                  <td className="px-4 py-2.5 text-xs capitalize text-slate-600">{e.portal}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
