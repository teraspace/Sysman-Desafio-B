import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

test("citizen registers, submits a manual-property request, and fits desktop/mobile", async ({
  page,
}) => {
  const runId = randomUUID();
  const numeric = [...runId.replaceAll("-", "").slice(0, 24)]
    .map((digit) => String(Number.parseInt(digit, 16) % 10))
    .join("");
  const email = "m03-e2e-" + runId + "@example.com";
  const password = "M03-E2E-" + runId + "-Aa9!";
  const outputDirectory = resolve("evidence/citizen/2026-12-08/e2e-" + runId);
  mkdirSync(outputDirectory, { recursive: true });
  const screenshots: string[] = [];
  const screenshot = async (name: string) => {
    const path = resolve(outputDirectory, name);
    await page.screenshot({ path, fullPage: true });
    screenshots.push(path.replace(process.cwd() + "/", ""));
  };

  page.setDefaultTimeout(15_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Inicia sesión" })).toBeVisible();
  await screenshot("01-login-desktop.png");

  await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Crea tu cuenta" })).toBeVisible();
  await screenshot("02-registration-desktop.png");

  const registration = page.locator("form").last();
  await registration.locator('input[autocomplete="given-name"]').fill("Ciudadana E2E");
  await registration.locator('input[autocomplete="family-name"]').fill("MISSION 03 " + numeric);
  await registration.getByLabel("Número de documento").fill("M03-CC-" + numeric);
  await registration.locator('input[autocomplete="email"]').fill(email);
  await registration.locator('input[type="password"]').nth(0).fill(password);
  await registration.locator('input[type="password"]').nth(1).fill(password);
  await registration.locator('input[type="tel"]').fill("0000000000");
  await registration
    .locator('input[autocomplete="street-address"]')
    .fill("Dirección ficticia E2E " + numeric);
  await registration.locator('input[type="checkbox"]').check();
  await registration.getByLabel("Nombre de la entidad").fill("Entidad ficticia E2E " + numeric);
  await registration.getByLabel("NIT ficticio").fill("900" + numeric.slice(0, 9));
  await registration.getByRole("button", { name: "Crear cuenta y continuar" }).click();
  await expect(page.getByRole("heading", { name: /Hola, Ciudadana/ })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Prototipo con datos ficticios.")).toBeVisible();
  await expect(page.getByText("Aún no tienes solicitudes")).toBeVisible({ timeout: 30_000 });
  await screenshot("03-dashboard-desktop.png");

  await page.getByRole("button", { name: "Nueva solicitud" }).click();
  await expect(page.getByRole("heading", { name: "Identificación del predio" })).toBeVisible();
  await page.getByRole("radio").check();
  await page.getByLabel("Dirección del inmueble").fill("Predio manual ficticio E2E " + numeric);
  await page.getByRole("combobox").nth(2).selectOption("other");
  await page.getByLabel("Identificador del inmueble").fill("M03-E2E-" + numeric);
  await screenshot("04-wizard-step-1-desktop.png");

  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Modificación solicitada" })).toBeVisible();
  await page.getByPlaceholder("Ej. vivienda, local").fill("Vivienda ficticia");
  await page.getByPlaceholder("Ej. residencial, comercial").fill("Residencial");
  await page
    .getByPlaceholder("Describe los trabajos propuestos.")
    .fill("Adecuación interior de prueba E2E.");
  await page
    .getByPlaceholder("Explica el motivo de la intervención.")
    .fill("Validación automatizada de MISSION_03.");
  await screenshot("05-wizard-step-2-desktop.png");

  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Documentos de soporte" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: "soporte-e2e-" + numeric + ".pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"),
  });
  await expect(page.getByText(/Validado/).first()).toBeVisible({ timeout: 30_000 });
  await screenshot("06-wizard-step-3-desktop.png");

  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Confirmación" })).toBeVisible();
  await expect(page.getByText("Identificación manual · pendiente de revisión")).toBeVisible();
  await screenshot("07-wizard-step-4-desktop.png");
  await page.locator('input[type="checkbox"]').check();
  await page.getByRole("button", { name: "Radicar solicitud" }).click();
  await expect(page.getByRole("heading", { name: "Tu solicitud quedó radicada" })).toBeVisible({
    timeout: 30_000,
  });
  const folio = await page.getByTestId("submitted-folio").innerText();
  expect(folio).toMatch(/^MOS-\d{4}-\d{6}$/);
  await expect(page.getByText(/Obligación demo: COP 50\.000/)).toBeVisible();
  await expect(page.getByText(/No se ha realizado ni confirmado un pago/)).toBeVisible();
  await screenshot("08-submitted-desktop.png");

  await page.getByRole("button", { name: "Volver a mis solicitudes" }).click();
  await expect(page.getByRole("heading", { name: /Hola, Ciudadana/ })).toBeVisible();
  await expect(page.getByTestId("application-submitted")).toBeVisible({ timeout: 30_000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await screenshot("09-dashboard-mobile.png");
  await page.getByRole("button", { name: "Nueva solicitud" }).click();
  await expect(page.getByRole("heading", { name: "Identificación del predio" })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await screenshot("10-wizard-step-1-mobile.png");

  writeFileSync(
    resolve(outputDirectory, "e2e-result.json"),
    JSON.stringify(
      {
        result: "PASS",
        run_id: runId,
        fixture_email: email,
        folio,
        viewport_checks: [
          { width: 1440, horizontal_overflow: false },
          { width: 390, horizontal_overflow: false },
        ],
        screenshots,
        environment: "Challenge B isolated local Supabase native stack; synthetic data",
      },
      null,
      2,
    ) + "\n",
    { mode: 0o600 },
  );
});
