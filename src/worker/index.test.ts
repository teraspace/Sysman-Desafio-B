import { describe, expect, it } from "vitest";
import { app } from "@/worker/index";

describe("Worker mínimo", () => {
  it("expone un health check sin cache", async () => {
    const response = await app.request("/api/health");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      service: "sysman-portal-foundation",
      status: "ok",
    });
  });
});
