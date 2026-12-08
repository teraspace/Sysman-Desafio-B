import { expect, test } from "@playwright/test";

test("Citizen portal loads and the local Hono health check is healthy", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Inicia sesión" })).toBeVisible();
  const health = await page.request.get("http://127.0.0.1:4173/api/health");
  expect(health.status()).toBe(200);
  expect(health.headers()["cache-control"]).toBe("no-store");
  await expect(health.json()).resolves.toEqual({
    service: "sysman-portal-foundation",
    status: "ok",
  });
});
