/**
 * Verifica que un archivo sea de verdad una imagen PNG, JPEG o WEBP
 * mirando sus primeros bytes ("firma" o magic bytes), en vez de confiar en
 * el tipo que declara el navegador, que se puede falsificar.
 */
export type TipoImagen = "image/png" | "image/jpeg" | "image/webp";

export function tipoRealDeImagen(bytes: Uint8Array): TipoImagen | null {
  if (bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return "image/webp";
  }
  return null;
}

/** Lee el inicio del archivo y devuelve su tipo real, o null si no es imagen. */
export async function verificarImagen(archivo: File): Promise<TipoImagen | null> {
  const inicio = new Uint8Array(await archivo.slice(0, 16).arrayBuffer());
  return tipoRealDeImagen(inicio);
}
