/**
 * IP del cliente y rangos de red (CIDR), sin dependencias de Node: lo usa
 * también proxy.ts.
 *
 * IP: en producción la tienda corre detrás de un proxy inverso (Nginx,
 * Azure App Service, Vercel…) que AGREGA la IP real al final de
 * X-Forwarded-For. Lo que viene antes lo puede escribir cualquiera, así que
 * se toma la entrada que agregó el último proxy de confianza:
 * PROXIES_CONFIABLES (1 por defecto). Sin cabecera (desarrollo local) se
 * devuelve "local".
 */
export function ipDeCabeceras(headers: Headers): string {
  const reenviada = headers.get("x-forwarded-for");
  if (reenviada) {
    const lista = reenviada.split(",").map((s) => s.trim()).filter(Boolean);
    const saltos = Math.max(1, Number(process.env.PROXIES_CONFIABLES ?? "1") || 1);
    const ip = lista[Math.max(0, lista.length - saltos)];
    if (ip) return normalizarIp(ip);
  }
  const real = headers.get("x-real-ip");
  return real ? normalizarIp(real.trim()) : "local";
}

function normalizarIp(ip: string): string {
  // "::ffff:192.168.1.5" (IPv4 dentro de IPv6) → "192.168.1.5"
  const mapeada = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return (mapeada ? mapeada[1] : ip).toLowerCase();
}

function ipv4ABigInt(ip: string): bigint | null {
  const partes = ip.split(".");
  if (partes.length !== 4) return null;
  let valor = BigInt(0);
  for (const parte of partes) {
    if (!/^\d{1,3}$/.test(parte) || Number(parte) > 255) return null;
    valor = (valor << BigInt(8)) + BigInt(Number(parte));
  }
  return valor;
}

function ipv6ABigInt(ip: string): bigint | null {
  if (!ip.includes(":")) return null;
  const [cabeza, cola, extra] = ip.split("::");
  if (extra !== undefined) return null;
  const a = cabeza ? cabeza.split(":") : [];
  const b = cola !== undefined && cola !== "" ? cola.split(":") : [];
  const faltan = 8 - a.length - b.length;
  if (cola === undefined ? a.length !== 8 : faltan < 0) return null;
  const grupos = cola === undefined ? a : [...a, ...Array(faltan).fill("0"), ...b];
  let valor = BigInt(0);
  for (const g of grupos) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
    valor = (valor << BigInt(16)) + BigInt(parseInt(g, 16));
  }
  return valor;
}

/** ¿La IP está dentro del rango? Acepta "10.0.0.0/8", "2001:db8::/32" o una IP sola. */
export function ipEnRango(ip: string, rango: string): boolean {
  const [base, prefijoTexto] = rango.trim().split("/");
  const esV4 = base.includes(".");
  const bits = esV4 ? 32 : 128;
  const prefijo = prefijoTexto === undefined ? bits : Number(prefijoTexto);
  if (!Number.isInteger(prefijo) || prefijo < 0 || prefijo > bits) return false;
  const aNumero = esV4 ? ipv4ABigInt : ipv6ABigInt;
  const a = aNumero(normalizarIp(ip));
  const b = aNumero(base.toLowerCase());
  if (a === null || b === null) return false;
  const corrimiento = BigInt(bits - prefijo);
  return a >> corrimiento === b >> corrimiento;
}

export function ipPermitida(ip: string, rangos: string[]): boolean {
  return rangos.some((rango) => ipEnRango(ip, rango));
}

/**
 * Restricción del panel en producción (proxy.ts):
 * - ADMIN_IPS_PERMITIDAS: lista separada por comas de IPs o rangos CIDR
 *   (la red de la empresa o la de la VPN). Vacío = sin restricción por red.
 * - ADMIN_HOST: subdominio exclusivo del panel (p. ej. panel.novastore.pe).
 *   Vacío = el panel responde en cualquier dominio.
 * Quien no cumpla recibe un 404: ni siquiera se le confirma que el panel existe.
 */
export function accesoAlPanel(headers: Headers, host: string | null): { permitido: boolean; motivo?: string; ip: string } {
  const ip = ipDeCabeceras(headers);
  const hostPanel = process.env.ADMIN_HOST?.trim().toLowerCase();
  if (hostPanel && (host ?? "").split(":")[0].toLowerCase() !== hostPanel) {
    return { permitido: false, motivo: "dominio", ip };
  }
  const rangos = (process.env.ADMIN_IPS_PERMITIDAS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (rangos.length > 0 && (ip === "local" || !ipPermitida(ip, rangos))) {
    // "local" = sin cabecera de proxy: en producción eso no debería pasar,
    // así que se trata como fuera de la red permitida.
    return { permitido: false, motivo: "red", ip };
  }
  return { permitido: true, ip };
}
