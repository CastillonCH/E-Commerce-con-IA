import { NextResponse } from "next/server";
import { getStaffSession } from "@/lib/auth";
import { query } from "@/lib/db";

// v_dataset_entrenamiento ya trae exactamente las columnas que pide la
// Fase 5 (CRISP-DM) para reentrenar: producto_id, imagen_url, titulo,
// descripcion, marca, departamento, categoria, etiqueta (indice_clase).
const COLUMNAS = [
  "producto_id",
  "imagen_url",
  "titulo",
  "descripcion",
  "marca",
  "departamento",
  "categoria",
  "etiqueta",
] as const;

// Un texto que empieza con = + - @ (o tab/retorno) se ejecuta como fÃ³rmula
// al abrir el CSV en Excel ("CSV injection"): se le antepone un apÃ³strofo.
function escaparCampoCsv(valor: unknown): string {
  if (valor === null || valor === undefined) return "";
  let texto = String(valor);
  if (typeof valor === "string" && /^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  if (/[",\r\n]/.test(texto)) {
    return `"${texto.replace(/"/g, '""')}"`;
  }
  return texto;
}

export async function GET() {
  const session = await getStaffSession(["ADMIN"]);
  if (!session) {
    return NextResponse.json({ detail: "No autorizado." }, { status: 403 });
  }

  const filas = await query<Record<(typeof COLUMNAS)[number], unknown>>(
    `SELECT * FROM v_dataset_entrenamiento ORDER BY producto_id`,
  );

  const lineas = [
    COLUMNAS.join(","),
    ...filas.map((fila) => COLUMNAS.map((columna) => escaparCampoCsv(fila[columna])).join(",")),
  ];

  return new NextResponse(lineas.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="dataset_entrenamiento_${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
