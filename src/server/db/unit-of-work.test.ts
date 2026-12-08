import { describe, expect, it } from "vitest";
import { PostgresUnitOfWork } from "@/server/db/unit-of-work";
import type { VerifiedIdentity } from "@/security/supabase-jwt";

describe("PostgresUnitOfWork authorization boundary", () => {
  it("rejects an identity that did not pass the JWT verifier", async () => {
    const provider = {
      connect: async () => {
        throw new Error("must_not_connect");
      },
    };
    const uow = new PostgresUnitOfWork(provider);
    const forged = {
      subject: "5d87128c-a98d-4cb5-a08d-8f965ab66f1d",
      claims: { sub: "5d87128c-a98d-4cb5-a08d-8f965ab66f1d", role: "authenticated" },
    } as VerifiedIdentity;

    await expect(uow.runAsUser(forged, async () => "unexpected")).rejects.toThrow("JWT verificada");
  });
});
