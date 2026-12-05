import { describe, expect, it, beforeEach, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { safeRedirect } from "@/lib/safe-redirect";
import { tipoRealDeImagen } from "@/lib/imagen-segura";
import { consultarLimite, consumirLimite, registrarIntento, reiniciarTodosLosLimites } from "@/lib/rate-limit";
import { diasHabilesRestantes, esDiaHabil, sumarDiasHabiles } from "@/lib/dias-habiles";
import { origenPermitido } from "@/lib/origen";

describe("safeRedirect (redirección abierta)", () => {
  it("rechaza tab y saltos de línea que el navegador convierte en //otro.com", () => {
    expect(safeRedirect("/\t/evil.com")).toBe("/");
    expect(safeRedirect("/\n/evil.com")).toBe("/");
    expect(safeRedirect("/%09/evil.com")).toBe("/%09/evil.com"); // codificado: sigue siendo una ruta propia
  });
  it("rechaza barras invertidas en cualquier posición", () => {
    expect(safeRedirect("/\\evil.com")).toBe("/");
    expect(safeRedirect("/a\\b")).toBe("/");
  });
  it("mantiene rutas, query y hash propios", () => {
    expect(safeRedirect("/checkout?producto=1&cantidad=2#pago")).toBe("/checkout?producto=1&cantidad=2#pago");
  });
});

describe("tipoRealDeImagen (firma del archivo)", () => {
  it("reconoce PNG, JPEG y WEBP por sus primeros bytes", () => {
    expect(tipoRealDeImagen(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(tipoRealDeImagen(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(tipoRealDeImagen(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
  });
  it("rechaza un HTML o un script renombrado como imagen", () => {
    expect(tipoRealDeImagen(new TextEncoder().encode("<html><script>"))).toBeNull();
    expect(tipoRealDeImagen(new Uint8Array([]))).toBeNull();
  });
});

describe("límite de intentos", () => {
  beforeEach(() => reiniciarTodosLosLimites());
  it("bloquea después del máximo y dice cuándo reintentar", () => {
    for (let i = 0; i < 5; i++) registrarIntento("prueba");
    const estado = consultarLimite("prueba", 5, 60_000);
    expect(estado.permitido).toBe(false);
    expect(estado.reintentarEn).toBeGreaterThan(0);
  });
  it("consumirLimite cuenta cada uso", () => {
    expect(consumirLimite("uso", 2, 60_000).permitido).toBe(true);
    expect(consumirLimite("uso", 2, 60_000).permitido).toBe(true);
    expect(consumirLimite("uso", 2, 60_000).permitido).toBe(false);
  });
});

describe("días hábiles (plazo del Libro de Reclamaciones)", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  it("salta fines de semana y feriados nacionales", () => {
    expect(esDiaHabil(d("2026-12-05"))).toBe(false); // sábado
    expect(esDiaHabil(d("2026-12-08"))).toBe(false); // Inmaculada Concepción
    expect(esDiaHabil(d("2026-12-09"))).toBe(false); // Batalla de Ayacucho
    expect(esDiaHabil(d("2026-04-02"))).toBe(false); // Jueves Santo 2026
    expect(esDiaHabil(d("2026-04-03"))).toBe(false); // Viernes Santo 2026
    expect(esDiaHabil(d("2026-12-07"))).toBe(true); // lunes
  });
  it("15 días hábiles desde el viernes 4/12/2026 caen el 30/12/2026", () => {
    // Hábiles: 7, 10, 11, 14-18, 21-24, 28, 29, 30 (8, 9 y 25 son feriados).
    expect(sumarDiasHabiles(d("2026-12-04"), 15).toISOString().slice(0, 10)).toBe("2026-12-30");
    expect(diasHabilesRestantes(d("2026-12-30"), d("2026-12-04"))).toBe(15);
  });
});

describe("origenPermitido (CSRF)", () => {
  const req = (origin?: string) =>
    new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { host: "localhost:3000", ...(origin ? { origin } : {}) },
    });
  it("acepta el mismo origen y peticiones sin navegador", () => {
    expect(origenPermitido(req("http://localhost:3000"))).toBe(true);
    expect(origenPermitido(req())).toBe(true);
  });
  it("rechaza otro sitio", () => {
    expect(origenPermitido(req("https://evil.com"))).toBe(false);
  });
});
