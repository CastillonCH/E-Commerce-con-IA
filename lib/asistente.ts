// Asistente virtual de la tienda: entiende el mensaje del cliente por
// reglas (palabras clave, sin modelo de lenguaje externo) y decide qué
// hacer. La respuesta la arma app/api/asistente/route.ts con datos reales
// del catálogo, los pedidos del cliente y, si manda una foto, la IA de
// clasificación (CU1 + CU2, la misma de la carga de productos).

export type Intencion =
  | { tipo: "saludo" }
  | { tipo: "pedido"; codigo: string | null }
  | { tipo: "faq"; tema: TemaFaq }
  | { tipo: "ofertas" }
  | { tipo: "asesor" }
  | { tipo: "foto" }
  | { tipo: "buscar"; consulta: string };

export type TemaFaq = "envio" | "devoluciones" | "pagos" | "horario";

export const RESPUESTAS_FAQ: Record<TemaFaq, string> = {
  envio:
    "Enviamos a todo el Perú y el envío es gratis en compras desde S/ 199. Puedes seguir tu pedido en Mi perfil › Mis pedidos o preguntándome con su código (por ejemplo, PED-10000001).",
  devoluciones:
    "Tienes 30 días desde la entrega para pedir un cambio o devolución sin costo, con el producto en su empaque original.",
  pagos:
    "Puedes pagar con tarjeta de crédito o débito, con Yape o Plin, o contra entrega. Tus datos de pago viajan cifrados.",
  horario:
    "Este asistente responde las 24 horas. Si prefieres hablar con una persona, te conecto con un asesor por WhatsApp.",
};

const PATRON_CODIGO = /\bPED-?\d{4,}\b/i;

const PALABRAS_VACIAS = new Set(
  (
    "hola buenas buenos dias tardes noches quiero quisiera busco buscando buscar necesito tienes tienen hay venden " +
    "me un una unos unas el la los las de del para por con sin y o que algun alguna algo ver mostrar muestrame " +
    "dame por favor porfa precio precios cuanto cuesta barato barata comprar compra tienda productos producto " +
    "mi mis tu su sus es son esta estan al lo le se como donde cual cuales"
  ).split(" "),
);

export function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function contiene(texto: string, palabras: string[]): boolean {
  return palabras.some((p) => new RegExp(`(^|\\s)${p}`).test(texto));
}

export function palabrasClave(texto: string): string[] {
  return normalizar(texto)
    .split(" ")
    .filter((p) => p.length > 2 && !PALABRAS_VACIAS.has(p));
}

export function detectarIntencion(mensaje: string, conFoto = false): Intencion {
  if (conFoto) return { tipo: "foto" };
  const original = mensaje.trim();
  const texto = normalizar(original);
  if (!texto) return { tipo: "saludo" };

  const codigo = original.match(PATRON_CODIGO)?.[0]?.toUpperCase().replace(/^PED-?/, "PED-") ?? null;
  if (codigo || contiene(texto, ["pedido", "orden", "rastre", "seguimiento", "mi compra", "donde esta"])) {
    return { tipo: "pedido", codigo };
  }
  if (contiene(texto, ["asesor", "humano", "persona", "whatsapp", "reclamo", "queja", "hablar con"])) {
    return { tipo: "asesor" };
  }
  if (contiene(texto, ["devol", "cambio", "reembols", "garantia"])) return { tipo: "faq", tema: "devoluciones" };
  if (contiene(texto, ["envio", "delivery", "despacho", "llega", "demora", "entrega"])) return { tipo: "faq", tema: "envio" };
  if (contiene(texto, ["pago", "pagar", "tarjeta", "yape", "plin", "contra entrega", "cuotas"])) return { tipo: "faq", tema: "pagos" };
  if (contiene(texto, ["horario", "atienden", "abierto"])) return { tipo: "faq", tema: "horario" };
  if (contiene(texto, ["oferta", "descuento", "promo", "rebaja", "liquidacion"])) return { tipo: "ofertas" };
  if (contiene(texto, ["foto", "imagen", "que categoria", "clasific"])) return { tipo: "foto" };

  const claves = palabrasClave(original);
  if (claves.length === 0) return { tipo: "saludo" };
  return { tipo: "buscar", consulta: claves.join(" ") };
}
