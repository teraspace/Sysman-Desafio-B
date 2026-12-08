# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: foundation.spec.ts >> Foundation page reports the local Hono health check
- Location: tests/e2e/foundation.spec.ts:3:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('heading', { name: 'Fundación del portal' })
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByRole('heading', { name: 'Fundación del portal' }) with timeout 5000ms
  - waiting for getByRole('heading', { name: 'Fundación del portal' })

```

```yaml
- main:
  - complementary:
    - paragraph: Portal ciudadano
    - paragraph: Trámites y seguimiento
    - paragraph: Prototipo · MISSION_03
    - heading "Tu trámite, claro desde el primer paso." [level=1]
    - paragraph: Prepara una solicitud de modificación de inmueble y consulta su avance en un solo lugar.
    - paragraph: Tus documentos permanecen privados y asociados a tu cuenta.
    - paragraph: Esta experiencia usa datos ficticios y no es un servicio municipal oficial.
  - paragraph: Bienvenido
  - heading "Inicia sesión" [level=2]
  - paragraph: Accede a tus solicitudes y borradores.
  - text: Correo electrónico*
  - textbox "nombre@correo.com"
  - text: Contraseña*
  - textbox "Tu contraseña"
  - button "Ingresar a mi cuenta"
  - button "Crear cuenta"
  - button "Olvidé mi contraseña"
```

# Test source

```ts
  1 | import { expect, test } from "@playwright/test";
  2 | 
  3 | test("Foundation page reports the local Hono health check", async ({ page }) => {
  4 |   await page.goto("/");
> 5 |   await expect(page.getByRole("heading", { name: "Fundación del portal" })).toBeVisible();
    |                                                                             ^ Error: expect(locator).toBeVisible() failed
  6 |   await expect(page.getByText("Worker ok")).toBeVisible();
  7 | });
  8 | 
```