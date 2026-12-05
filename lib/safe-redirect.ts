// Solo deja volver a rutas de ESTE sitio. Rechaza:
// - URLs absolutas ("https://otro.com") y protocolo-relativas ("//otro.com");
// - barras invertidas ("/\otro.com"), que el navegador trata como "/";
// - caracteres de control (tab, salto de línea…): el parser de URL los
//   elimina, así que "/\t/otro.com" terminaría siendo "//otro.com".
// Además se valida con el parser real de URL que el origen no cambie.
const BASE = "http://novastore.invalid";

export function safeRedirect(from: string | null | undefined, fallback = "/"): string {
  if (!from || typeof from !== "string") return fallback;
  if (/[\u0000-\u001F\u007F\\]/.test(from)) return fallback;
  if (!from.startsWith("/") || from.startsWith("//")) return fallback;
  try {
    const url = new URL(from, BASE);
    if (url.origin !== BASE) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
