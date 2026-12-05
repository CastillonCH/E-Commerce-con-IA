/**
 * Datos del proveedor que exige mostrar el Libro de Reclamaciones y que
 * usan los Términos y la Política de Privacidad. NovaStore Perú S.A.C. es el
 * caso de estudio del proyecto: antes de operar de verdad, completar estas
 * variables en .env.local con los datos reales de la empresa.
 */
export const EMPRESA = {
  razonSocial: process.env.EMPRESA_RAZON_SOCIAL || "NovaStore Perú S.A.C.",
  nombreComercial: "NovaStore",
  ruc: process.env.EMPRESA_RUC || "",
  domicilio: process.env.EMPRESA_DOMICILIO || "",
  correoAtencion: process.env.EMPRESA_CORREO_ATENCION || "",
  correoPrivacidad: process.env.EMPRESA_CORREO_PRIVACIDAD || process.env.EMPRESA_CORREO_ATENCION || "",
};

/** Texto a mostrar cuando un dato de la empresa todavía no se configuró. */
export function datoEmpresa(valor: string): string {
  return valor || "(por completar: ver .env.example)";
}

/** Versión vigente de los Términos y la Política de Privacidad. */
export const VERSION_DOCUMENTOS_LEGALES = "5 de diciembre de 2026";
