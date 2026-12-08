# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: citizen.spec.ts >> citizen registers, submits a manual-property request, and fits desktop/mobile
- Location: tests/e2e/citizen.spec.ts:6:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText(/No se ha realizado ni confirmado ningún pago/)
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText(/No se ha realizado ni confirmado ningún pago/) with timeout 5000ms
  - waiting for getByText(/No se ha realizado ni confirmado ningún pago/)

```

```yaml
- main:
  - paragraph: Envío recibido
  - heading "Tu solicitud quedó radicada" [level=1]
  - paragraph: Este es un folio local de demostración. No es una constancia oficial ni tiene validez jurídica.
  - paragraph: Número de radicado
  - paragraph: MOS-2026-000004
  - paragraph: "Estado del trámite: Radicada"
  - paragraph: "Obligación demo: COP 50.000 · pendiente. No se ha realizado ni confirmado un pago. La revisión de identidad, relación y soportes está pendiente de validación humana."
  - button "Volver a mis solicitudes"
```

# Test source

```ts
  1   | import { mkdirSync, writeFileSync } from "node:fs";
  2   | import { randomUUID } from "node:crypto";
  3   | import { resolve } from "node:path";
  4   | import { expect, test } from "@playwright/test";
  5   | 
  6   | test("citizen registers, submits a manual-property request, and fits desktop/mobile", async ({ page }) => {
  7   |   const runId = randomUUID();
  8   |   const numeric = [...runId.replaceAll("-", "").slice(0, 24)]
  9   |     .map((digit) => String(Number.parseInt(digit, 16) % 10)).join("");
  10  |   const email = "m03-e2e-" + runId + "@example.com";
  11  |   const password = "M03-E2E-" + runId + "-Aa9!";
  12  |   const outputDirectory = resolve("evidence/citizen/2026-12-08/e2e-" + runId);
  13  |   mkdirSync(outputDirectory, { recursive: true });
  14  |   const screenshots: string[] = [];
  15  |   const screenshot = async (name: string) => {
  16  |     const path = resolve(outputDirectory, name);
  17  |     await page.screenshot({ path, fullPage: true });
  18  |     screenshots.push(path.replace(process.cwd() + "/", ""));
  19  |   };
  20  | 
  21  |   page.setDefaultTimeout(15_000);
  22  |   await page.setViewportSize({ width: 1440, height: 1000 });
  23  |   await page.goto("/");
  24  |   await expect(page.getByRole("heading", { name: "Inicia sesión" })).toBeVisible();
  25  |   await screenshot("01-login-desktop.png");
  26  | 
  27  |   await page.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  28  |   await expect(page.getByRole("heading", { name: "Crea tu cuenta" })).toBeVisible();
  29  |   await screenshot("02-registration-desktop.png");
  30  | 
  31  |   const registration = page.locator("form").last();
  32  |   await registration.locator('input[autocomplete="given-name"]').fill("Ciudadana E2E");
  33  |   await registration.locator('input[autocomplete="family-name"]').fill("MISSION 03 " + numeric);
  34  |   await registration.getByLabel("Número de documento").fill("M03-CC-" + numeric);
  35  |   await registration.locator('input[autocomplete="email"]').fill(email);
  36  |   await registration.locator('input[type="password"]').nth(0).fill(password);
  37  |   await registration.locator('input[type="password"]').nth(1).fill(password);
  38  |   await registration.locator('input[type="tel"]').fill("0000000000");
  39  |   await registration.locator('input[autocomplete="street-address"]').fill("Dirección ficticia E2E " + numeric);
  40  |   await registration.locator('input[type="checkbox"]').check();
  41  |   await registration.getByLabel("Nombre de la entidad").fill("Entidad ficticia E2E " + numeric);
  42  |   await registration.getByLabel("NIT ficticio").fill("900" + numeric.slice(0, 9));
  43  |   await registration.getByRole("button", { name: "Crear cuenta y continuar" }).click();
  44  |   await expect(page.getByRole("heading", { name: /Hola, Ciudadana/ })).toBeVisible({ timeout: 30_000 });
  45  |   await expect(page.getByText("Prototipo con datos ficticios.")).toBeVisible();
  46  |   await screenshot("03-dashboard-desktop.png");
  47  | 
  48  |   await page.getByRole("button", { name: "Nueva solicitud" }).click();
  49  |   await expect(page.getByRole("heading", { name: "Identificación del predio" })).toBeVisible();
  50  |   await page.getByRole("radio").check();
  51  |   await page.getByLabel("Dirección del inmueble").fill("Predio manual ficticio E2E " + numeric);
  52  |   await page.getByRole("combobox").nth(2).selectOption("other");
  53  |   await page.getByLabel("Identificador del inmueble").fill("M03-E2E-" + numeric);
  54  |   await screenshot("04-wizard-step-1-desktop.png");
  55  | 
  56  |   await page.getByRole("button", { name: "Continuar" }).click();
  57  |   await expect(page.getByRole("heading", { name: "Modificación solicitada" })).toBeVisible();
  58  |   await page.getByPlaceholder("Ej. vivienda, local").fill("Vivienda ficticia");
  59  |   await page.getByPlaceholder("Ej. residencial, comercial").fill("Residencial");
  60  |   await page.getByPlaceholder("Describe los trabajos propuestos.").fill("Adecuación interior de prueba E2E.");
  61  |   await page.getByPlaceholder("Explica el motivo de la intervención.").fill("Validación automatizada de MISSION_03.");
  62  |   await screenshot("05-wizard-step-2-desktop.png");
  63  | 
  64  |   await page.getByRole("button", { name: "Continuar" }).click();
  65  |   await expect(page.getByRole("heading", { name: "Documentos de soporte" })).toBeVisible();
  66  |   await page.locator('input[type="file"]').setInputFiles({
  67  |     name: "soporte-e2e-" + numeric + ".pdf",
  68  |     mimeType: "application/pdf",
  69  |     buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"),
  70  |   });
  71  |   await expect(page.getByText(/Validado/).first()).toBeVisible({ timeout: 30_000 });
  72  |   await screenshot("06-wizard-step-3-desktop.png");
  73  | 
  74  |   await page.getByRole("button", { name: "Continuar" }).click();
  75  |   await expect(page.getByRole("heading", { name: "Confirmación" })).toBeVisible();
  76  |   await expect(page.getByText("Identificación manual · pendiente de revisión")).toBeVisible();
  77  |   await screenshot("07-wizard-step-4-desktop.png");
  78  |   await page.locator('input[type="checkbox"]').check();
  79  |   await page.getByRole("button", { name: "Radicar solicitud" }).click();
  80  |   await expect(page.getByRole("heading", { name: "Tu solicitud quedó radicada" })).toBeVisible({ timeout: 30_000 });
  81  |   const folio = await page.getByTestId("submitted-folio").innerText();
  82  |   expect(folio).toMatch(/^MOS-\d{4}-\d{6}$/);
  83  |   await expect(page.getByText(/Obligación demo: COP 50\.000/)).toBeVisible();
> 84  |   await expect(page.getByText(/No se ha realizado ni confirmado ningún pago/)).toBeVisible();
      |                                                                                ^ Error: expect(locator).toBeVisible() failed
  85  |   await screenshot("08-submitted-desktop.png");
  86  | 
  87  |   await page.getByRole("button", { name: "Volver a mis solicitudes" }).click();
  88  |   await expect(page.getByRole("heading", { name: /Hola, Ciudadana/ })).toBeVisible();
  89  |   await page.setViewportSize({ width: 390, height: 844 });
  90  |   await page.evaluate(() => window.scrollTo(0, 0));
  91  |   await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  92  |   await screenshot("09-dashboard-mobile.png");
  93  |   await page.getByRole("button", { name: "Nueva solicitud" }).click();
  94  |   await expect(page.getByRole("heading", { name: "Identificación del predio" })).toBeVisible();
  95  |   await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  96  |   await screenshot("10-wizard-step-1-mobile.png");
  97  | 
  98  |   writeFileSync(resolve(outputDirectory, "e2e-result.json"), JSON.stringify({
  99  |     result: "PASS", run_id: runId, fixture_email: email, folio,
  100 |     viewport_checks: [{ width: 1440, horizontal_overflow: false }, { width: 390, horizontal_overflow: false }],
  101 |     screenshots,
  102 |     environment: "Challenge B isolated local Supabase native stack; synthetic data",
  103 |   }, null, 2) + "\n", { mode: 0o600 });
  104 | });
  105 | 
```