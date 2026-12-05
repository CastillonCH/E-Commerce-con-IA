import { test, expect, type Page } from "@playwright/test";

// Cumplimiento normativo (Libro de Reclamaciones, Términos, Privacidad) y
// controles de seguridad visibles desde el navegador.

async function entrarComo(page: Page, email: string, destino: RegExp) {
  await page.goto("/admin/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill("NovaStore2026!");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(destino);
}

test.describe("j. Legal y seguridad", () => {
  test("el pie de página enlaza a Términos, Privacidad y Libro de Reclamaciones", async ({ page }) => {
    await page.goto("/");
    const pie = page.locator("footer");
    await pie.getByRole("link", { name: "Términos y condiciones" }).click();
    await expect(page.getByRole("heading", { name: "Términos y condiciones" })).toBeVisible();
    await page.goto("/");
    await pie.getByRole("link", { name: "Política de privacidad" }).click();
    await expect(page.getByRole("heading", { name: "Política de privacidad" })).toBeVisible();
    await page.goto("/");
    await pie.getByRole("link", { name: "Libro de reclamaciones" }).last().click();
    await expect(page.getByRole("heading", { name: "Libro de Reclamaciones" })).toBeVisible();
  });

  test("un consumidor registra un reclamo y el admin lo ve con su plazo de 15 días hábiles", async ({ page }) => {
    const detalle = `Llegó con la caja dañada (prueba E2E ${Date.now()}).`;
    await page.goto("/libro-de-reclamaciones");
    await page.getByLabel("Nombre completo").fill("Consumidor E2E");
    await page.getByLabel("Número de documento").fill("12345678");
    await page.getByLabel("Domicilio").fill("Av. Siempre Viva 123, Lima");
    await page.getByLabel("Correo electrónico").fill("consumidor-e2e@example.com");
    await page.getByLabel("Descripción del producto o servicio").fill("Licuadora de 1,5 L");
    await page.getByLabel("Detalle", { exact: true }).fill(detalle);
    await page.getByLabel("Pedido del consumidor (qué solicitas)").fill("Cambio por una unidad nueva.");
    await page.getByRole("checkbox", { name: /Declaro que la información es verdadera/ }).check();
    await page.getByRole("button", { name: "Enviar hoja de reclamación" }).click();

    await expect(page.getByText("Hoja de reclamación registrada")).toBeVisible();
    const codigo = (await page.getByText(/^LR-\d{4}-\d{6}$/).textContent())!.trim();

    await entrarComo(page, "admin@novastore.pe", /admin\/dashboard/);
    await page.goto("/admin/reclamaciones");
    const tarjeta = page.locator("article", { hasText: codigo });
    await expect(tarjeta.getByText(detalle)).toBeVisible();
    await expect(tarjeta.getByText(/Quedan \d+ días hábiles|Vence hoy/)).toBeVisible();

    await tarjeta.getByRole("textbox").fill("Coordinamos el cambio del producto sin costo para el cliente.");
    await tarjeta.getByRole("button", { name: "Registrar respuesta" }).click();
    await expect(tarjeta.getByText("Respondida")).toBeVisible();
  });

  test("el personal de CATALOGO no puede ver la bandeja de reclamaciones", async ({ page }) => {
    await entrarComo(page, "catalogo@novastore.pe", /admin\/productos/);
    await page.goto("/admin/reclamaciones");
    await expect(page).toHaveURL(/admin\/productos/);
  });

  test("el login no redirige a otro sitio aunque el enlace lo pida", async ({ page }) => {
    await page.goto("/login?from=%2F%09%2Fevil.example");
    await page.locator("#email").fill("maria.fernandez@gmail.com");
    await page.locator("#password").fill("NovaStore2026!");
    await page.locator("form").getByRole("button", { name: "Ingresar" }).click();
    await page.waitForLoadState("networkidle");
    expect(new URL(page.url()).hostname).toBe("localhost");
  });

  test("la página de producto envía las cabeceras de seguridad", async ({ page }) => {
    const respuesta = await page.goto("/");
    const cabeceras = respuesta!.headers();
    expect(cabeceras["content-security-policy"]).toContain("object-src 'none'");
    expect(cabeceras["x-frame-options"]).toBe("DENY");
    expect(cabeceras["x-content-type-options"]).toBe("nosniff");
  });
});
