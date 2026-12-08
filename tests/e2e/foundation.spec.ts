import { expect, test } from "@playwright/test";

test("Foundation page reports the local Hono health check", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Fundación del portal" })).toBeVisible();
  await expect(page.getByText("Worker ok")).toBeVisible();
});
