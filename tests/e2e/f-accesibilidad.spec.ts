import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";

const AXE_SOURCE = fs.readFileSync(
  path.join(process.cwd(), "node_modules/axe-core/axe.min.js"),
  "utf-8",
);

interface AxeViolation {
  id: string;
  impact?: string | null;
  description: string;
}

async function runAxe(page: Page): Promise<AxeViolation[]> {
  await page.addScriptTag({ content: AXE_SOURCE });
  return page.evaluate(async () => {
    // @ts-expect-error -- axe se inyecta en tiempo de ejecución vía addScriptTag
    const results = await window.axe.run();
    return results.violations;
  });
}

function hasBlockingViolations(violations: AxeViolation[]): boolean {
  return violations.some(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
}

test.describe("f. Accesibilidad (axe-core)", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
  });

  test("home sin violaciones críticas o serias", async ({ page }) => {
    await page.goto("/");
    const violations = await runAxe(page);
    expect(hasBlockingViolations(violations), JSON.stringify(violations, null, 2)).toBe(false);
  });

  test("página de login sin violaciones críticas o serias", async ({ page }) => {
    await page.goto("/login");
    const violations = await runAxe(page);
    expect(hasBlockingViolations(violations), JSON.stringify(violations, null, 2)).toBe(false);
  });

  test("detalle de producto sin violaciones críticas o serias", async ({ page }) => {
    await page.goto("/productos/1");
    const violations = await runAxe(page);
    expect(hasBlockingViolations(violations), JSON.stringify(violations, null, 2)).toBe(false);
  });

  test("panel de administración (dashboard) sin violaciones críticas o serias", async ({ page }) => {
    await page.goto("/admin/login");
    await page.locator("#email").fill("admin@novastore.pe");
    await page.locator("#password").fill("NovaStore2026!");
    await page.getByRole("button", { name: "Ingresar" }).click();
    await page.waitForURL(/admin\/dashboard/);
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

    const violations = await runAxe(page);
    expect(hasBlockingViolations(violations), JSON.stringify(violations, null, 2)).toBe(false);
  });
});
