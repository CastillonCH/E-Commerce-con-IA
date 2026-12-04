import { describe, expect, it } from "vitest";
import { detectarIntencion, palabrasClave } from "./asistente";

describe("detectarIntencion", () => {
  it("reconoce un código de pedido", () => {
    expect(detectarIntencion("¿Dónde está mi pedido PED-10000001?")).toEqual({ tipo: "pedido", codigo: "PED-10000001" });
  });
  it("reconoce el rastreo sin código", () => {
    expect(detectarIntencion("quiero rastrear mi compra")).toEqual({ tipo: "pedido", codigo: null });
  });
  it("responde preguntas frecuentes", () => {
    expect(detectarIntencion("¿Cuánto demora el envío a Arequipa?")).toEqual({ tipo: "faq", tema: "envio" });
    expect(detectarIntencion("quiero hacer una devolución")).toEqual({ tipo: "faq", tema: "devoluciones" });
    expect(detectarIntencion("¿puedo pagar con Yape?")).toEqual({ tipo: "faq", tema: "pagos" });
  });
  it("deriva a un asesor", () => {
    expect(detectarIntencion("quiero hablar con un asesor")).toEqual({ tipo: "asesor" });
  });
  it("busca productos con las palabras importantes", () => {
    expect(detectarIntencion("Hola, busco audífonos inalámbricos")).toEqual({ tipo: "buscar", consulta: "audifonos inalambricos" });
  });
  it("con foto siempre clasifica", () => {
    expect(detectarIntencion("", true)).toEqual({ tipo: "foto" });
  });
  it("un saludo no busca nada", () => {
    expect(detectarIntencion("hola buenas tardes")).toEqual({ tipo: "saludo" });
  });
});

describe("palabrasClave", () => {
  it("quita palabras vacías y tildes", () => {
    expect(palabrasClave("¿Tienen zapatillas para correr?")).toEqual(["zapatillas", "correr"]);
  });
});
