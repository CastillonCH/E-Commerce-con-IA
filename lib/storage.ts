import "server-only";
import { randomUUID } from "crypto";
import { mkdir, unlink, writeFile } from "fs/promises";
import path from "path";
import { APP_CONFIG } from "./config";

const TIPOS_PERMITIDOS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
const TAMANO_MAXIMO_BYTES = 5 * 1024 * 1024;

export class ImagenInvalidaError extends Error {}

export async function guardarImagenProducto(archivo: File): Promise<string> {
  const extension = TIPOS_PERMITIDOS[archivo.type];
  if (!extension) {
    throw new ImagenInvalidaError(
      `Tipo de imagen no soportado (${archivo.type || "desconocido"}). Usa PNG, JPG o WEBP.`,
    );
  }
  if (archivo.size > TAMANO_MAXIMO_BYTES) {
    throw new ImagenInvalidaError("La imagen no puede superar los 5 MB.");
  }

  const buffer = Buffer.from(await archivo.arrayBuffer());
  const nombreArchivo = `${randomUUID()}.${extension}`;

  const connectionString = process.env.AZURE_STORAGE_CONNECTION_STRING;
  if (connectionString) {
    return subirAAzureBlob(connectionString, nombreArchivo, buffer, archivo.type);
  }

  const carpeta = path.join(process.cwd(), "public", "uploads", "productos");
  await mkdir(carpeta, { recursive: true });
  await writeFile(path.join(carpeta, nombreArchivo), buffer);
  return `${APP_CONFIG.siteUrl}/uploads/productos/${nombreArchivo}`;
}

const NOMBRE_SUBIDO = /\/(?:uploads\/)?productos\/([0-9a-f-]{36}\.(?:png|jpg|webp))$/i;

export async function eliminarImagenProducto(url: string): Promise<void> {
  let ruta: string;
  try {
    ruta = new URL(url).pathname;
  } catch {
    return;
  }
  const nombreArchivo = NOMBRE_SUBIDO.exec(ruta)?.[1];
  if (!nombreArchivo) return;

  try {
    const connectionString = process.env.AZURE_STORAGE_CONNECTION_STRING;
    if (connectionString && !ruta.startsWith("/uploads/")) {
      const { BlobServiceClient } = await import("@azure/storage-blob");
      const cliente = BlobServiceClient.fromConnectionString(connectionString);
      await cliente.getContainerClient("productos").deleteBlob(nombreArchivo, { deleteSnapshots: "include" });
      return;
    }
    if (ruta.startsWith("/uploads/productos/")) {
      await unlink(path.join(process.cwd(), "public", "uploads", "productos", nombreArchivo));
    }
  } catch {
    // archivo ya borrado o sin permisos: no bloquea la eliminación
  }
}

async function subirAAzureBlob(
  connectionString: string,
  nombreArchivo: string,
  buffer: Buffer,
  contentType: string,
): Promise<string> {
  const { BlobServiceClient } = await import("@azure/storage-blob");
  const cliente = BlobServiceClient.fromConnectionString(connectionString);
  const contenedor = cliente.getContainerClient("productos");
  await contenedor.createIfNotExists({ access: "blob" });
  const blob = contenedor.getBlockBlobClient(nombreArchivo);
  await blob.uploadData(buffer, { blobHTTPHeaders: { blobContentType: contentType } });
  return blob.url;
}
