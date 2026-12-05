import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { clasificarProducto, type ClasificarResponse } from "@/lib/ai-client";
import { listOfertas, listProducts } from "@/lib/data/products-repo";
import { listOrdersByEmail } from "@/lib/data/orders-repo";
import { detectarIntencion, normalizar, palabrasClave, RESPUESTAS_FAQ } from "@/lib/asistente";
import { CATEGORIAS_IA } from "@/lib/taxonomy";
import { verificarImagen } from "@/lib/imagen-segura";
import { origenPermitido, respuestaOrigenInvalido } from "@/lib/origen";
import { LIMITES, consumirLimite, ipDelCliente, respuestaLimite } from "@/lib/rate-limit";
import type { OrderStatus, Product } from "@/types";

// Asistente virtual de la tienda (ver lib/asistente.ts). Responde con
// datos reales: catálogo publicado, pedidos del cliente que inició sesión
// y, si manda una foto, la IA de clasificación de NovaStore.

export interface ProductoAsistente {
  id: string;
  nombre: string;
  precio: number;
  imagen: string;
  categoria: string;
}

export interface RespuestaAsistente {
  texto: string;
  productos?: ProductoAsistente[];
  acciones?: { etiqueta: string; href: string; externo?: boolean }[];
  ia?: { categoria: string; confianza: number };
}

const MAX_FOTO = 5 * 1024 * 1024;
const ESTADO_PEDIDO: Record<OrderStatus, string> = {
  pendiente: "está pendiente: lo estamos preparando",
  en_camino: "está en camino",
  entregado: "ya fue entregado",
  cancelado: "fue cancelado",
};

const aTarjeta = (p: Product): ProductoAsistente => ({
  id: p.id,
  nombre: p.nombre,
  precio: p.precio,
  imagen: p.imagen_url,
  categoria: p.categoria_ia,
});

// Si una palabra nombra una categoría ("zapatillas", "peluches"…), se
// muestran los productos de esa categoría aunque el nombre no la incluya.
const CATEGORIAS = Object.values(CATEGORIAS_IA).flat() as string[];
function categoriaMencionada(consulta: string): string | undefined {
  const palabras = palabrasClave(consulta).map((p) => p.replace(/(es|s)$/, ""));
  return CATEGORIAS.find((c) => {
    const nombre = normalizar(c);
    return palabras.some((p) => p.length > 3 && nombre.includes(p));
  });
}

async function buscar(consulta: string): Promise<Product[]> {
  const exactos = await listProducts({ q: consulta });
  if (exactos.length > 0) return exactos;
  const categoria = categoriaMencionada(consulta);
  if (categoria) {
    const deLaCategoria = await listProducts({ categoria });
    if (deLaCategoria.length > 0) return deLaCategoria;
  }
  // Si la frase completa no aparece, prueba palabra por palabra.
  const vistos = new Map<string, Product>();
  for (const palabra of palabrasClave(consulta)) {
    for (const p of await listProducts({ q: palabra })) vistos.set(p.id, p);
  }
  return [...vistos.values()];
}

// Modelo de imagen de la tienda (iteración 9). ResNet-50 y EfficientNet-B0
// siguen cargados solo para detectar duplicados: promediarlos con SigLIP 2
// empeoraba la búsqueda por foto.
const MODELO_IMAGEN_PRINCIPAL = "cu1-siglip-v1";

function soloImagen(c: ClasificarResponse): { categoria: string; confianza: number } {
  const principal = c.por_modelo.find((m) => m.codigo_modelo === MODELO_IMAGEN_PRINCIPAL);
  if (principal) return { categoria: principal.categoria, confianza: principal.confianza };
  const imagen = c.por_modelo.filter((m) => m.tipo === "imagen");
  if (imagen.length === 0) return c.resultado;
  const suma = new Map<string, number>();
  for (const modelo of imagen) {
    for (const t of modelo.top_k) suma.set(t.categoria, (suma.get(t.categoria) ?? 0) + t.prob / imagen.length);
  }
  const [categoria, confianza] = [...suma.entries()].sort((x, y) => y[1] - x[1])[0];
  return { categoria, confianza };
}

export async function POST(request: Request) {
  if (!origenPermitido(request)) return respuestaOrigenInvalido();
  const ip = ipDelCliente(request);
  const uso = consumirLimite(`asistente:ip:${ip}`, LIMITES.asistentePorIp.maximo, LIMITES.asistentePorIp.ventanaMs);
  if (!uso.permitido) return respuestaLimite(uso.reintentarEn);

  let mensaje = "";
  let foto: File | null = null;
  try {
    const tipo = request.headers.get("content-type") ?? "";
    if (tipo.includes("multipart/form-data")) {
      const datos = await request.formData();
      mensaje = String(datos.get("mensaje") ?? "");
      const archivo = datos.get("foto");
      if (archivo instanceof File && archivo.size > 0) foto = archivo;
    } else {
      mensaje = String((await request.json())?.mensaje ?? "");
    }
  } catch {
    return NextResponse.json({ detail: "Mensaje inválido." }, { status: 400 });
  }
  mensaje = mensaje.slice(0, 500);
  if (foto) {
    // Cada foto ocupa el servicio de IA: límite propio, más estricto.
    const usoFoto = consumirLimite(`asistente:foto:${ip}`, LIMITES.asistenteFotoPorIp.maximo, LIMITES.asistenteFotoPorIp.ventanaMs);
    if (!usoFoto.permitido) return respuestaLimite(usoFoto.reintentarEn);
    // Se mira el contenido real del archivo, no el tipo que dice el navegador.
    if (foto.size > MAX_FOTO || (await verificarImagen(foto)) === null) {
      return NextResponse.json({ texto: "La foto debe ser una imagen de hasta 5 MB (JPG, PNG o WEBP)." } satisfies RespuestaAsistente);
    }
  }

  const intencion = detectarIntencion(mensaje, foto !== null);
  let respuesta: RespuestaAsistente;

  switch (intencion.tipo) {
    case "saludo":
      respuesta = {
        texto:
          "¡Hola! Soy el asistente de NovaStore. Puedo buscar productos, decirte el estado de tu pedido, responder dudas de envíos, pagos o devoluciones y, si me mandas una foto, te digo en qué categoría está con nuestra IA.",
      };
      break;

    case "faq":
      respuesta = { texto: RESPUESTAS_FAQ[intencion.tema] };
      break;

    case "asesor":
      respuesta = {
        texto: "Te conecto con un asesor de NovaStore por WhatsApp.",
        acciones: [{ etiqueta: "Abrir WhatsApp", href: "whatsapp", externo: true }],
      };
      break;

    case "ofertas": {
      const ofertas = (await listOfertas()).slice(0, 4);
      respuesta = {
        texto: ofertas.length ? "Estas son algunas ofertas de hoy:" : "Por ahora no hay ofertas activas.",
        productos: ofertas.map(aTarjeta),
        acciones: [{ etiqueta: "Ver todas las ofertas", href: "/productos?ofertas=1" }],
      };
      break;
    }

    case "pedido": {
      const sesion = await getSession();
      if (!sesion || sesion.role !== "CLIENT") {
        respuesta = {
          texto: "Para ver el estado de tus pedidos necesito que inicies sesión con tu cuenta de cliente.",
          acciones: [{ etiqueta: "Iniciar sesión", href: "/login?from=/perfil/pedidos" }],
        };
        break;
      }
      const pedidos = await listOrdersByEmail(sesion.email);
      const pedido = intencion.codigo ? pedidos.find((p) => p.id.toUpperCase() === intencion.codigo) : pedidos[0];
      if (!pedido) {
        respuesta = {
          texto: intencion.codigo
            ? `No encontré el pedido ${intencion.codigo} en tu cuenta. Revisa el código en Mis pedidos.`
            : "Todavía no tienes pedidos en tu cuenta.",
          acciones: [{ etiqueta: "Ir a Mis pedidos", href: "/perfil/pedidos" }],
        };
        break;
      }
      respuesta = {
        texto: `Tu pedido ${pedido.id} ${ESTADO_PEDIDO[pedido.estado]}. Total: S/ ${pedido.total.toFixed(2)}, ${pedido.items.length} producto${pedido.items.length === 1 ? "" : "s"}.`,
        acciones: [{ etiqueta: "Ver detalle", href: "/perfil/pedidos" }],
      };
      break;
    }

    case "foto": {
      if (!foto) {
        respuesta = { texto: "Mándame una foto con el botón de la cámara y te digo qué producto es y dónde encontrarlo." };
        break;
      }
      try {
        const conTexto = mensaje.trim().length > 0;
        const clasificacion = await clasificarProducto({ titulo: mensaje.trim() || "producto", descripcion: "", imagen: foto });
        // Solo foto: el texto no dice nada, así que se usa solo el modelo de
        // imagen (SigLIP 2); con texto, la fusión de imagen y texto.
        const { categoria, confianza } = conTexto ? clasificacion.resultado : soloImagen(clasificacion);
        const similares = (await listProducts({ categoria })).slice(0, 4);
        const pct = Math.round(confianza * 100);
        respuesta = {
          texto:
            clasificacion.modo === "demo"
              ? `En modo demostración, la categoría sugerida es ${categoria}.`
              : `Nuestra IA reconoce esta foto como ${categoria} (${pct} % de confianza).${similares.length ? " Te muestro productos de esa categoría:" : ""}`,
          ia: { categoria, confianza },
          productos: similares.map(aTarjeta),
        };
      } catch {
        respuesta = { texto: "No pude analizar la foto en este momento. Prueba de nuevo en unos minutos o cuéntame qué buscas." };
      }
      break;
    }

    case "buscar": {
      const encontrados = (await buscar(intencion.consulta)).slice(0, 4);
      respuesta = encontrados.length
        ? {
            texto: `Encontré esto para «${intencion.consulta}»:`,
            productos: encontrados.map(aTarjeta),
            acciones: [{ etiqueta: "Ver todos los resultados", href: `/?q=${encodeURIComponent(intencion.consulta)}` }],
          }
        : {
            texto: `No encontré productos para «${intencion.consulta}». Prueba con otra palabra o mándame una foto del producto.`,
            acciones: [{ etiqueta: "Hablar con un asesor", href: "whatsapp", externo: true }],
          };
      break;
    }
  }

  return NextResponse.json(respuesta);
}
