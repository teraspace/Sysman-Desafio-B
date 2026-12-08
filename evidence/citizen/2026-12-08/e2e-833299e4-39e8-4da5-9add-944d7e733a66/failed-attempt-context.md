# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: citizen.spec.ts >> citizen registers, submits a manual-property request, and fits desktop/mobile
- Location: tests/e2e/citizen.spec.ts:6:1

# Error details

```
TimeoutError: locator.fill: Timeout 15000ms exceeded.
Call log:
  - waiting for locator('form').last().locator('input[maxlength="160"]')

```

# Page snapshot

```yaml
- main [ref=e3]:
  - generic [ref=e4]:
    - complementary [ref=e5]:
      - generic [ref=e7]:
        - generic [ref=e14]:
          - paragraph [ref=e15]: Portal ciudadano
          - paragraph [ref=e16]: Trámites y seguimiento
        - paragraph [ref=e17]: Prototipo · MISSION_03
        - heading "Tu trámite, claro desde el primer paso." [level=1] [ref=e18]
        - paragraph [ref=e19]: Prepara una solicitud de modificación de inmueble y consulta su avance en un solo lugar.
      - generic [ref=e20]:
        - paragraph [ref=e25]: Tus documentos permanecen privados y asociados a tu cuenta.
        - paragraph [ref=e30]: Esta experiencia usa datos ficticios y no es un servicio municipal oficial.
    - generic [ref=e32]:
      - button "Volver" [ref=e33]
      - paragraph [ref=e36]: Registro ciudadano
      - heading "Crea tu cuenta" [level=2] [ref=e37]
      - generic [ref=e38]:
        - generic [ref=e39]:
          - generic [ref=e40]:
            - generic [ref=e41]: Nombres*
            - textbox [ref=e42]: Ciudadana E2E
          - generic [ref=e43]:
            - generic [ref=e44]: Apellidos*
            - textbox [ref=e45]: MISSION 03 833299443948430590339443
        - generic [ref=e46]:
          - generic [ref=e47]:
            - generic [ref=e48]: Tipo de documento*
            - combobox [ref=e49]:
              - option "Cédula de ciudadanía (CC)" [selected]
              - option "Pasaporte"
              - option "Otro"
          - generic [ref=e50]:
            - generic [ref=e51]: Número de documento*
            - textbox [ref=e52]: M03-CC-833299443948430590339443
        - generic [ref=e53]:
          - generic [ref=e54]: Correo electrónico*
          - textbox "nombre@correo.com" [ref=e55]: m03-e2e-833299e4-39e8-4da5-9add-944d7e733a66@example.com
        - generic [ref=e56]:
          - generic [ref=e57]:
            - generic [ref=e58]: Contraseña*
            - textbox [ref=e59]: M03-E2E-833299e4-39e8-4da5-9add-944d7e733a66-Aa9!
          - generic [ref=e60]:
            - generic [ref=e61]: Confirmar contraseña*
            - textbox [ref=e62]: M03-E2E-833299e4-39e8-4da5-9add-944d7e733a66-Aa9!
        - generic [ref=e63]:
          - generic [ref=e64]:
            - generic [ref=e65]: Teléfono de contacto*
            - textbox [ref=e66]: "0000000000"
          - generic [ref=e67]:
            - generic [ref=e68]: Dirección de contacto*
            - textbox [ref=e69]: Dirección ficticia E2E 833299443948430590339443
        - generic [ref=e70] [cursor=pointer]:
          - checkbox "También representaré una entidad jurídica ficticia La relación se crea solo para el prototipo. Conocer el NIT no valida representación legal." [checked] [active] [ref=e71]
          - generic [ref=e72]:
            - generic [ref=e73]: También representaré una entidad jurídica ficticia
            - generic [ref=e74]: La relación se crea solo para el prototipo. Conocer el NIT no valida representación legal.
        - generic [ref=e75]:
          - generic [ref=e76]:
            - generic [ref=e77]: Nombre de la entidad*
            - textbox [ref=e78]
          - generic [ref=e79]:
            - generic [ref=e80]: NIT ficticio*
            - textbox [ref=e81]
          - paragraph [ref=e82]: Se generará una representación sintética y una entidad nueva. No se consultan registros externos ni se concede acceso a entidades existentes.
        - button "Crear cuenta y continuar" [ref=e83]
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
  34  |   await registration.locator("input").nth(2).fill("M03-CC-" + numeric);
  35  |   await registration.locator('input[autocomplete="email"]').fill(email);
  36  |   await registration.locator('input[type="password"]').nth(0).fill(password);
  37  |   await registration.locator('input[type="password"]').nth(1).fill(password);
  38  |   await registration.locator('input[type="tel"]').fill("0000000000");
  39  |   await registration.locator('input[autocomplete="street-address"]').fill("Dirección ficticia E2E " + numeric);
  40  |   await registration.locator('input[type="checkbox"]').check();
> 41  |   await registration.locator('input[maxlength="160"]').fill("Entidad ficticia E2E " + numeric);
      |                                                        ^ TimeoutError: locator.fill: Timeout 15000ms exceeded.
  42  |   await registration.locator('input[maxlength="40"]').first().fill("900" + numeric.slice(0, 9));
  43  |   await registration.getByRole("button", { name: "Crear cuenta y continuar" }).click();
  44  |   await expect(page.getByRole("heading", { name: /Hola, Ciudadana/ })).toBeVisible({ timeout: 30_000 });
  45  |   await expect(page.getByText("Prototipo con datos ficticios.")).toBeVisible();
  46  |   await screenshot("03-dashboard-desktop.png");
  47  | 
  48  |   await page.getByRole("button", { name: "Nueva solicitud" }).click();
  49  |   await expect(page.getByRole("heading", { name: "Identificación del predio" })).toBeVisible();
  50  |   await page.getByRole("radio").check();
  51  |   await page.locator('input[maxlength="180"]').fill("Predio manual ficticio E2E " + numeric);
  52  |   await page.getByRole("combobox").nth(2).selectOption("other");
  53  |   await page.locator('input[maxlength="80"]').fill("M03-E2E-" + numeric);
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
  84  |   await expect(page.getByText(/No se ha realizado ni confirmado ningún pago/)).toBeVisible();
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