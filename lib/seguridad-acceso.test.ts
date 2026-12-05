import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { codificarBase32, codigoHotp, codigoTotp, decodificarBase32, generarCodigosRespaldo, uriOtpauth, verificarTotp } from "@/lib/totp";
import { ipDeCabeceras, ipEnRango, accesoAlPanel } from "@/lib/red";
import { crearDesafio, verificarSolucion } from "@/lib/captcha";
import { cifrar, descifrar } from "@/lib/cifrado";
import { createHash } from "crypto";

describe("TOTP (RFC 6238 / RFC 4226)", () => {
  // Vectores oficiales del RFC 6238 (SHA-1, secreto ASCII "12345678901234567890"),
  // últimos 6 dígitos de los códigos de 8 del apéndice B.
  const secreto = codificarBase32(Buffer.from("12345678901234567890"));
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ])("t=%i s → %s", (segundos, esperado) => {
    expect(codigoTotp(secreto, segundos * 1000)).toBe(esperado);
  });
  it("HOTP del RFC 4226, contador 0 → 755224", () => {
    expect(codigoHotp(Buffer.from("12345678901234567890"), 0)).toBe("755224");
  });
  it("base32 ida y vuelta", () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255, 128, 64]);
    expect(decodificarBase32(codificarBase32(bytes)).equals(bytes)).toBe(true);
  });
  it("acepta ±30 s de desfase y rechaza un código ya usado", () => {
    const ahora = 1_800_000_000_000;
    const codigo = codigoTotp(secreto, ahora - 30_000);
    const paso = verificarTotp(secreto, codigo, null, ahora);
    expect(paso).not.toBeNull();
    expect(verificarTotp(secreto, codigo, paso, ahora)).toBeNull(); // anti-repetición
    expect(verificarTotp(secreto, codigoTotp(secreto, ahora - 120_000), null, ahora)).toBeNull(); // muy viejo
    expect(verificarTotp(secreto, "12345", null, ahora)).toBeNull();
  });
  it("URI otpauth para la app y códigos de respaldo XXXX-XXXX", () => {
    expect(uriOtpauth(secreto, "admin@novastore.pe")).toMatch(/^otpauth:\/\/totp\/NovaStore%3Aadmin%40novastore\.pe\?secret=/);
    const codigos = generarCodigosRespaldo();
    expect(codigos).toHaveLength(8);
    codigos.forEach((c) => expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/));
    expect(new Set(codigos).size).toBe(8);
  });
});

describe("red: IP del cliente y rangos permitidos", () => {
  it("toma la IP que agregó el proxy de confianza, no la que inventa el cliente", () => {
    const h = new Headers({ "x-forwarded-for": "1.2.3.4, 190.40.10.5" });
    expect(ipDeCabeceras(h)).toBe("190.40.10.5");
    expect(ipDeCabeceras(new Headers())).toBe("local");
  });
  it("compara rangos CIDR IPv4 e IPv6", () => {
    expect(ipEnRango("10.8.0.25", "10.8.0.0/24")).toBe(true);
    expect(ipEnRango("10.8.1.25", "10.8.0.0/24")).toBe(false);
    expect(ipEnRango("190.40.10.5", "190.40.10.5")).toBe(true);
    expect(ipEnRango("::ffff:10.8.0.3", "10.8.0.0/16")).toBe(true);
    expect(ipEnRango("2001:db8::1", "2001:db8::/32")).toBe(true);
    expect(ipEnRango("2001:db9::1", "2001:db8::/32")).toBe(false);
    expect(ipEnRango("no-es-ip", "10.0.0.0/8")).toBe(false);
  });
  it("el panel responde solo desde la red y el dominio permitidos", () => {
    vi.stubEnv("ADMIN_IPS_PERMITIDAS", "10.8.0.0/24");
    vi.stubEnv("ADMIN_HOST", "panel.novastore.pe");
    const dentro = new Headers({ "x-forwarded-for": "10.8.0.7" });
    expect(accesoAlPanel(dentro, "panel.novastore.pe").permitido).toBe(true);
    expect(accesoAlPanel(dentro, "novastore.pe").permitido).toBe(false);
    expect(accesoAlPanel(new Headers({ "x-forwarded-for": "200.1.1.1" }), "panel.novastore.pe").permitido).toBe(false);
    expect(accesoAlPanel(new Headers(), "panel.novastore.pe").permitido).toBe(false);
    vi.unstubAllEnvs();
    expect(accesoAlPanel(new Headers(), "localhost:3000").permitido).toBe(true);
  });
});

describe("CAPTCHA de prueba de trabajo", () => {
  function resolver(d: ReturnType<typeof crearDesafio>) {
    for (let n = 0; n <= d.maximo; n++) {
      if (createHash("sha256").update(`${d.sal}${n}`).digest("hex") === d.desafio) return n;
    }
    throw new Error("sin solución");
  }
  it("acepta una solución correcta una sola vez", () => {
    const d = crearDesafio();
    const solucion = { sal: d.sal, numero: resolver(d), desafio: d.desafio, firma: d.firma };
    expect(verificarSolucion(solucion)).toBe(true);
    expect(verificarSolucion(solucion)).toBe(false); // no se puede reutilizar
  });
  it("rechaza número equivocado, firma falsa o datos basura", () => {
    const d = crearDesafio();
    const n = resolver(d);
    expect(verificarSolucion({ sal: d.sal, numero: n + 1, desafio: d.desafio, firma: d.firma })).toBe(false);
    expect(verificarSolucion({ sal: d.sal, numero: n, desafio: d.desafio, firma: "0".repeat(64) })).toBe(false);
    expect(verificarSolucion(null)).toBe(false);
    expect(verificarSolucion({ numero: "1" })).toBe(false);
  });
});

describe("cifrado del secreto del doble factor", () => {
  it("cifra y descifra; cada cifrado es distinto y no contiene el texto", () => {
    const a = cifrar("JBSWY3DPEHPK3PXP");
    const b = cifrar("JBSWY3DPEHPK3PXP");
    expect(a).not.toBe(b);
    expect(a).not.toContain("JBSWY3DPEHPK3PXP");
    expect(descifrar(a)).toBe("JBSWY3DPEHPK3PXP");
  });
  it("detecta si alguien alteró el dato cifrado", () => {
    const partes = cifrar("SECRETO").split(":");
    partes[3] = Buffer.from("otro").toString("base64url");
    expect(() => descifrar(partes.join(":"))).toThrow();
  });
});
