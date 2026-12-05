/**
 * Días hábiles en Perú para el plazo del Libro de Reclamaciones: la
 * respuesta debe darse en no más de 15 días hábiles improrrogables
 * (Código de Protección y Defensa del Consumidor, art. 24, y DS 101-2022-PCM).
 *
 * Hábil = lunes a viernes que no sea feriado nacional. Los feriados fijos
 * están abajo; Jueves y Viernes Santo se calculan con la fecha de Pascua.
 * Revisar la lista cada año: el Congreso puede crear feriados nuevos y el
 * Ejecutivo declarar días no laborables (estos últimos no se incluyen).
 */
const FERIADOS_FIJOS = [
  "01-01", // Año Nuevo
  "05-01", // Día del Trabajo
  "06-07", // Batalla de Arica y Día de la Bandera
  "06-29", // San Pedro y San Pablo
  "07-23", // Día de la Fuerza Aérea del Perú
  "07-28", // Fiestas Patrias
  "07-29", // Fiestas Patrias
  "08-06", // Batalla de Junín
  "08-30", // Santa Rosa de Lima
  "10-08", // Combate de Angamos
  "11-01", // Todos los Santos
  "12-08", // Inmaculada Concepción
  "12-09", // Batalla de Ayacucho
  "12-25", // Navidad
];

/** Domingo de Pascua (algoritmo anónimo gregoriano). Mes 1-12. */
function pascua(anio: number): { mes: number; dia: number } {
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return { mes, dia };
}

const dosDigitos = (n: number) => String(n).padStart(2, "0");

function esFeriado(fecha: Date): boolean {
  const mmdd = `${dosDigitos(fecha.getUTCMonth() + 1)}-${dosDigitos(fecha.getUTCDate())}`;
  if (FERIADOS_FIJOS.includes(mmdd)) return true;
  const { mes, dia } = pascua(fecha.getUTCFullYear());
  const domingo = Date.UTC(fecha.getUTCFullYear(), mes - 1, dia);
  const t = Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate());
  const unDia = 86_400_000;
  return t === domingo - 3 * unDia || t === domingo - 2 * unDia; // Jueves y Viernes Santo
}

export function esDiaHabil(fecha: Date): boolean {
  const dia = fecha.getUTCDay();
  return dia !== 0 && dia !== 6 && !esFeriado(fecha);
}

/** Fecha de hoy en Lima (UTC-5), como fecha "pura" a medianoche UTC. */
export function hoyEnLima(ahora = new Date()): Date {
  const lima = new Date(ahora.getTime() - 5 * 3600_000);
  return new Date(Date.UTC(lima.getUTCFullYear(), lima.getUTCMonth(), lima.getUTCDate()));
}

/** Suma `n` días hábiles a una fecha (sin contar el día de inicio). */
export function sumarDiasHabiles(desde: Date, n: number): Date {
  const fecha = new Date(desde.getTime());
  let contados = 0;
  while (contados < n) {
    fecha.setUTCDate(fecha.getUTCDate() + 1);
    if (esDiaHabil(fecha)) contados++;
  }
  return fecha;
}

/** Días hábiles que faltan desde hoy hasta `limite` (negativo si ya venció). */
export function diasHabilesRestantes(limite: Date, hoy = hoyEnLima()): number {
  if (limite.getTime() === hoy.getTime()) return 0;
  const signo = limite > hoy ? 1 : -1;
  const fecha = new Date(hoy.getTime());
  let dias = 0;
  while (fecha.getTime() !== limite.getTime()) {
    fecha.setUTCDate(fecha.getUTCDate() + signo);
    if (esDiaHabil(fecha)) dias += signo;
  }
  return dias;
}

export const PLAZO_RESPUESTA_DIAS_HABILES = 15;

/** "2026-12-28" → "28/12/2026". */
export function formatoFecha(fecha: Date): string {
  return `${dosDigitos(fecha.getUTCDate())}/${dosDigitos(fecha.getUTCMonth() + 1)}/${fecha.getUTCFullYear()}`;
}
