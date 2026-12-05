import { test, expect, type Browser, type Page } from "@playwright/test";
import { codigoTotp } from "../../lib/totp";

// Doble factor (2FA) del personal, CAPTCHA tras varios fallos y registro de
// auditoría. Cada prueba usa su propia IP (x-forwarded-for) para que los
// límites de intentos de una no afecten a las demás.

let contadorIp = 10;
async function nuevaPagina(browser: Browser): Promise<Page> {
  const contexto = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `203.0.113.${contadorIp++}` } });
  return contexto.newPage();
}

async function entrarComoAdmin(page: Page) {
  await page.goto("/admin/login");
  await page.locator("#email").fill("admin@novastore.pe");
  await page.locator("#password").fill("NovaStore2026!");
  await page.getByRole("button", { name: "Ingresar" }).click();
  await page.waitForURL(/admin\/dashboard/);
}

/** El admin crea un empleado y este deja su contraseña definitiva. */
async function crearEmpleado(browser: Browser, admin: Page, nombre: string) {
  const email = `${nombre.toLowerCase().replace(/\s/g, "-")}-${Date.now()}@novastore.pe`;
  await admin.goto("/admin/personal");
  await admin.getByRole("button", { name: "Nuevo empleado" }).click();
  await admin.getByLabel("Nombre completo").fill(nombre);
  await admin.getByLabel("Correo de la empresa").fill(email);
  await admin.getByRole("button", { name: "Crear cuenta" }).click();
  const temporal = (await admin.getByTestId("password-temporal").textContent())!.trim();

  const empleado = await nuevaPagina(browser);
  await empleado.goto("/admin/login");
  await empleado.locator("#email").fill(email);
  await empleado.locator("#password").fill(temporal);
  await empleado.getByRole("button", { name: "Ingresar" }).click();
  await empleado.waitForURL(/admin\/cambiar-clave/);
  await empleado.getByLabel("Contraseña temporal").fill(temporal);
  await empleado.getByLabel("Nueva contraseña", { exact: true }).fill("ClaveSegura2026x");
  await empleado.getByLabel("Repite la nueva contraseña").fill("ClaveSegura2026x");
  await empleado.getByRole("button", { name: "Guardar contraseña" }).click();
  await empleado.waitForURL(/admin\/productos/);
  return { email, empleado };
}

async function ingresarPassword(page: Page, email: string, password: string) {
  await page.goto("/admin/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
}

test.describe("k. Doble factor, CAPTCHA y auditoría", () => {
  test("un empleado activa el doble factor y luego necesita el código para entrar", async ({ browser }) => {
    const admin = await nuevaPagina(browser);
    await entrarComoAdmin(admin);
    const { email, empleado } = await crearEmpleado(browser, admin, "Empleado Dosfa");

    // Configura el doble factor: QR + clave manual + primer código.
    await empleado.goto("/admin/doble-factor");
    await expect(empleado.getByRole("img", { name: /Código QR/ })).toBeVisible();
    const secreto = (await empleado.getByTestId("secreto-2fa").textContent())!.replace(/\s/g, "");
    await empleado.getByLabel(/código de 6 dígitos/).fill(codigoTotp(secreto));
    await empleado.getByRole("button", { name: "Activar doble factor" }).click();
    const codigosRespaldo = (await empleado.getByTestId("codigos-respaldo").locator("li").allTextContents()).map((c) => c.trim());
    expect(codigosRespaldo).toHaveLength(8);

    // Nuevo ingreso: la contraseña sola ya no basta.
    const otra = await nuevaPagina(browser);
    await ingresarPassword(otra, email, "ClaveSegura2026x");
    await expect(otra.getByLabel("Código de verificación")).toBeVisible();
    await otra.goto("/admin/productos");
    await otra.waitForURL(/admin\/login/); // sin código no hay sesión

    await ingresarPassword(otra, email, "ClaveSegura2026x");
    await otra.getByLabel("Código de verificación").fill("000000");
    await otra.getByRole("button", { name: "Verificar" }).click();
    await expect(otra.getByText(/Código incorrecto/)).toBeVisible();

    // Código del siguiente intervalo (el del alta ya se usó y no se puede repetir).
    await otra.getByLabel("Código de verificación").fill(codigoTotp(secreto, Date.now() + 30_000));
    await otra.getByRole("button", { name: "Verificar" }).click();
    await otra.waitForURL(/admin\/productos/);

    // Con un código de respaldo también entra, y ese código ya no vuelve a servir.
    const tercera = await nuevaPagina(browser);
    await ingresarPassword(tercera, email, "ClaveSegura2026x");
    await tercera.getByRole("button", { name: /código de respaldo/ }).click();
    await tercera.getByLabel("Código de respaldo").fill(codigosRespaldo[0]);
    await tercera.getByRole("button", { name: "Verificar" }).click();
    await tercera.waitForURL(/admin\/productos/);

    // El admin ve el doble factor activo y puede restablecerlo.
    await admin.goto("/admin/personal");
    const fila = admin.getByRole("row").filter({ hasText: email });
    await expect(fila.getByText("Doble factor activado")).toBeVisible();
    await fila.getByRole("button", { name: /Restablecer doble factor/ }).click();
    await admin.getByRole("button", { name: "Restablecer", exact: true }).click();
    await expect(admin.getByText(/Doble factor de .* restablecido/)).toBeVisible();

    // Y todo queda en la auditoría.
    await admin.goto(`/admin/auditoria?buscar=${encodeURIComponent(email)}`);
    await expect(admin.getByRole("cell", { name: "Doble factor activado" }).first()).toBeVisible();
    await expect(admin.getByRole("cell", { name: "Código de respaldo usado" }).first()).toBeVisible();
  });

  test("tras 3 contraseñas equivocadas el login exige el CAPTCHA, y queda en la auditoría", async ({ browser }) => {
    const admin = await nuevaPagina(browser);
    await entrarComoAdmin(admin);
    const { email } = await crearEmpleado(browser, admin, "Empleado Captcha");

    const atacante = await nuevaPagina(browser);
    for (let i = 0; i < 3; i++) {
      await ingresarPassword(atacante, email, `incorrecta-${i}`);
      // (Next agrega su propio role="alert" vacío para anunciar rutas.)
      await expect(atacante.locator("p[role=alert]")).toHaveText(/incorrectos/);
    }
    await expect(atacante.getByTestId("captcha")).toBeVisible();
    await atacante.locator("#password").fill("ClaveSegura2026x");
    await expect(atacante.getByRole("button", { name: "Ingresar" })).toBeDisabled();
    // Al marcarla, la casilla se reemplaza por el progreso: click, no check.
    await atacante.locator("#captcha").click();
    await expect(atacante.getByText("Verificado: no eres un robot")).toBeVisible({ timeout: 20_000 });
    await atacante.getByRole("button", { name: "Ingresar" }).click();
    await atacante.waitForURL(/admin\/productos/);

    await admin.goto(`/admin/auditoria?resultado=fallo&buscar=${encodeURIComponent(email)}`);
    await expect(admin.getByRole("row").filter({ hasText: email })).toHaveCount(3);
  });

  test("el registro de auditoría muestra los ingresos y no es accesible para CATALOGO", async ({ browser }) => {
    const admin = await nuevaPagina(browser);
    await entrarComoAdmin(admin);
    await admin.goto("/admin/auditoria?portal=panel&resultado=exito&buscar=admin%40novastore.pe");
    await expect(admin.getByRole("heading", { name: "Auditoría de accesos" })).toBeVisible();
    await expect(admin.getByRole("row").filter({ hasText: "admin@novastore.pe" }).first()).toBeVisible();

    const catalogo = await nuevaPagina(browser);
    await catalogo.goto("/admin/login");
    await catalogo.locator("#email").fill("catalogo@novastore.pe");
    await catalogo.locator("#password").fill("NovaStore2026!");
    await catalogo.getByRole("button", { name: "Ingresar" }).click();
    await catalogo.waitForURL(/admin\/productos/);
    await catalogo.goto("/admin/auditoria");
    await expect(catalogo).toHaveURL(/admin\/productos/);
  });
});
