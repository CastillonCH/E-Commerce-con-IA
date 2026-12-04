import Link from "next/link";
import {
  ArrowRight,
  Bot,
  Copy,
  Package,
  PackagePlus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Truck,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import {
  contarPublicacionIA,
  listProducts,
  listPendingReview,
  listPossibleDuplicates,
} from "@/lib/data/products-repo";
import { listOrders } from "@/lib/data/orders-repo";
import { listProveedores } from "@/lib/data/proveedores-repo";
import { DEPARTAMENTOS } from "@/lib/taxonomy";
import { EN_PRODUCCION } from "@/lib/historial-iteraciones";
import { formatCurrency } from "@/lib/utils";

const ESTADO_PEDIDO: Record<string, { etiqueta: string; color: string }> = {
  pendiente: { etiqueta: "Pendientes", color: "bg-amber-500" },
  en_camino: { etiqueta: "En camino", color: "bg-sky-500" },
  entregado: { etiqueta: "Entregados", color: "bg-emerald-500" },
  cancelado: { etiqueta: "Cancelados", color: "bg-slate-400" },
};

export default async function AdminDashboardPage() {
  const [products, orders, proveedores, pendingReview, duplicates, publicacion] = await Promise.all([
    listProducts(),
    listOrders(),
    listProveedores(),
    listPendingReview(),
    listPossibleDuplicates(),
    contarPublicacionIA(),
  ]);

  const ventas = orders.filter((o) => o.estado !== "cancelado").reduce((sum, o) => sum + o.total, 0);
  const stats: { label: string; value: string | number; icon: LucideIcon; tono: string }[] = [
    { label: "Productos publicados", value: products.length, icon: Package, tono: "from-blue-500 to-indigo-600" },
    { label: "Unidades en stock", value: products.reduce((s, p) => s + p.stock, 0), icon: TrendingUp, tono: "from-cyan-500 to-sky-600" },
    { label: "Pedidos", value: orders.length, icon: ShoppingBag, tono: "from-violet-500 to-fuchsia-600" },
    { label: "Ventas", value: formatCurrency(ventas), icon: Wallet, tono: "from-emerald-500 to-teal-600" },
  ];

  const porDepartamento = DEPARTAMENTOS.map((d) => ({ d, n: products.filter((p) => p.departamento === d).length }));
  const maxDepto = Math.max(1, ...porDepartamento.map((x) => x.n));
  const porEstado = Object.keys(ESTADO_PEDIDO).map((e) => ({ e, n: orders.filter((o) => o.estado === e).length }));
  const pctAuto = publicacion.clasificadas ? Math.round((publicacion.automaticas / publicacion.clasificadas) * 100) : 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Dashboard</h1>
          <p className="text-sm text-slate-500">Resumen de la tienda y del trabajo de la IA.</p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/admin/proveedores"
            className="flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            <Truck className="h-4 w-4" />
            Ver proveedores ({proveedores.filter((p) => p.activo).length})
          </Link>
          <Link
            href="/admin/productos/nuevo"
            className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-black"
          >
            <PackagePlus className="h-4 w-4" />
            Nuevo producto
          </Link>
        </div>
      </div>

      {/* Banda de la IA */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#1428a0] via-indigo-700 to-violet-700 p-5 text-[#fff] shadow-lg">
        <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-[#fff]/10" />
        <div className="pointer-events-none absolute -bottom-20 right-24 h-40 w-40 rounded-full bg-[#fff]/5" />
        <div className="relative flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-3">
            <span className="rounded-2xl bg-[#fff]/15 p-3">
              <Bot className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm text-[#fff]/80">Clasificación automática · iteración {EN_PRODUCCION.numero}</p>
              <p className="text-xl font-bold">
                La IA acierta {Math.round(EN_PRODUCCION.fusion.acc * 1000) / 10}% de los productos nuevos
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-6 text-sm">
            <div>
              <p className="text-2xl font-bold">{publicacion.automaticas}</p>
              <p className="text-[#fff]/75">publicadas solas ({pctAuto}%)</p>
            </div>
            <div>
              <p className="text-2xl font-bold">{publicacion.clasificadas}</p>
              <p className="text-[#fff]/75">fichas clasificadas</p>
            </div>
            <Link href="/admin/modelos" className="flex items-center gap-1.5 self-center rounded-full bg-[#fff]/15 px-4 py-2 font-semibold hover:bg-[#fff]/25">
              Ver modelos <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map(({ label, value, icon: Icon, tono }) => (
          <div key={label} className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className={`rounded-xl bg-gradient-to-br ${tono} p-3 text-[#fff] shadow-md`}>
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-900">{value}</p>
              <p className="text-sm text-slate-500">{label}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Link
          href="/admin/revision"
          className="group flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
        >
          <div className="rounded-xl bg-amber-50 p-3">
            <Sparkles className="h-5 w-5 text-amber-600" />
          </div>
          <div className="flex-1">
            <p className="text-2xl font-bold text-slate-900">{pendingReview.length}</p>
            <p className="text-sm text-slate-500">
              Producto{pendingReview.length === 1 ? "" : "s"} pendiente{pendingReview.length === 1 ? "" : "s"} de revisión de IA
            </p>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-1" />
        </Link>
        <Link
          href="/admin/duplicados"
          className="group flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
        >
          <div className="rounded-xl bg-blue-50 p-3">
            <Copy className="h-5 w-5 text-blue-600" />
          </div>
          <div className="flex-1">
            <p className="text-2xl font-bold text-slate-900">{duplicates.length}</p>
            <p className="text-sm text-slate-500">
              Posible{duplicates.length === 1 ? "" : "s"} duplicado{duplicates.length === 1 ? "" : "s"} detectado
              {duplicates.length === 1 ? "" : "s"}
            </p>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-1" />
        </Link>
        <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="rounded-xl bg-emerald-50 p-3">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
          </div>
          <div>
            <p className="text-2xl font-bold text-slate-900">{publicacion.automaticas}</p>
            <p className="text-sm text-slate-500">Publicadas por la IA sin revisión</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-900">Productos publicados por departamento</h2>
          <div className="flex flex-col gap-2.5">
            {porDepartamento.map(({ d, n }) => (
              <div key={d} className="flex items-center gap-3 text-sm">
                <span className="w-28 shrink-0 text-slate-600">{d}</span>
                <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-brand to-indigo-500"
                    style={{ width: `${Math.round((n / maxDepto) * 100)}%` }}
                  />
                </div>
                <span className="w-8 shrink-0 text-right font-semibold tabular-nums text-slate-800">{n}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-900">Pedidos por estado</h2>
          <div className="mb-4 flex h-4 overflow-hidden rounded-full bg-slate-100">
            {porEstado.map(({ e, n }) =>
              n > 0 ? (
                <div
                  key={e}
                  className={ESTADO_PEDIDO[e].color}
                  style={{ width: `${(n / Math.max(1, orders.length)) * 100}%` }}
                  title={`${ESTADO_PEDIDO[e].etiqueta}: ${n}`}
                />
              ) : null,
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {porEstado.map(({ e, n }) => (
              <div key={e} className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5">
                <span className={`h-2.5 w-2.5 rounded-full ${ESTADO_PEDIDO[e].color}`} />
                <span className="flex-1 text-sm text-slate-600">{ESTADO_PEDIDO[e].etiqueta}</span>
                <span className="font-semibold text-slate-900">{n}</span>
              </div>
            ))}
          </div>
          <Link href="/admin/pedidos" className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">
            Gestionar pedidos <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-sm font-semibold text-slate-900">Últimos productos clasificados por IA</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <caption className="sr-only">Últimos productos clasificados por IA</caption>
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th scope="col" className="py-2 pr-4 font-medium">Producto</th>
                <th scope="col" className="py-2 pr-4 font-medium">Departamento</th>
                <th scope="col" className="py-2 pr-4 font-medium">Categoría IA</th>
                <th scope="col" className="py-2 font-medium">Stock</th>
              </tr>
            </thead>
            <tbody>
              {[...products].reverse().slice(0, 6).map((product) => (
                <tr key={product.id} className="border-b border-slate-100 text-slate-700 last:border-0">
                  <td className="py-2.5 pr-4 font-medium text-slate-800">{product.nombre}</td>
                  <td className="py-2.5 pr-4">{product.departamento}</td>
                  <td className="py-2.5 pr-4">
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">
                      <Sparkles className="h-3 w-3" />
                      {product.categoria_ia}
                    </span>
                  </td>
                  <td className="py-2.5">{product.stock}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
