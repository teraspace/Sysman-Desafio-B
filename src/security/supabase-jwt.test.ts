import { createServer, type Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { verifySupabaseAccessToken } from "@/security/supabase-jwt";

describe("Supabase JWT verification", () => {
  let server: Server;
  let jwksUrl: string;
  let privateKey: CryptoKey;
  let wrongPrivateKey: CryptoKey;
  const issuer = "http://127.0.0.1/auth/v1";
  const kid = "test-signing-key";

  beforeEach(async () => {
    const generated = await generateKeyPair("ES256");
    const wrong = await generateKeyPair("ES256");
    privateKey = generated.privateKey;
    wrongPrivateKey = wrong.privateKey;
    const jwk = (await exportJWK(generated.publicKey)) as JWK;
    Object.assign(jwk, { kid, alg: "ES256", use: "sig" });
    server = createServer((request, response) => {
      if (request.url === "/jwks.json") {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ keys: [jwk] }));
        return;
      }
      response.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No se obtuvo puerto JWKS local");
    jwksUrl = `http://127.0.0.1:${address.port}/jwks.json`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  async function token(key: CryptoKey, overrides: Record<string, unknown> = {}): Promise<string> {
    return new SignJWT({ role: "authenticated", ...overrides })
      .setProtectedHeader({ alg: "ES256", kid })
      .setIssuer(issuer)
      .setAudience("authenticated")
      .setSubject("5d87128c-a98d-4cb5-a08d-8f965ab66f1d")
      .setIssuedAt()
      .setExpirationTime("2m")
      .sign(key);
  }

  it("acepta JWT firmado con una clave JWKS y audiencia/emisor válidos", async () => {
    const signed = await token(privateKey);
    const identity = await verifySupabaseAccessToken(signed, { jwksUrl, issuer });
    expect(identity.subject).toBe("5d87128c-a98d-4cb5-a08d-8f965ab66f1d");
    expect(identity.claims.role).toBe("authenticated");
  });

  it("rechaza firmas no confiables y claims de rol no permitidos", async () => {
    const forged = await token(wrongPrivateKey);
    await expect(verifySupabaseAccessToken(forged, { jwksUrl, issuer })).rejects.toThrow();
    const badRole = await token(privateKey, { role: "service_role" });
    await expect(verifySupabaseAccessToken(badRole, { jwksUrl, issuer })).rejects.toThrow();
  });

  it("rechaza un emisor o una audiencia distintos", async () => {
    const signed = await new SignJWT({ role: "authenticated" })
      .setProtectedHeader({ alg: "ES256", kid })
      .setIssuer("https://untrusted.example")
      .setAudience("other")
      .setSubject("5d87128c-a98d-4cb5-a08d-8f965ab66f1d")
      .setExpirationTime("2m")
      .sign(privateKey);
    await expect(verifySupabaseAccessToken(signed, { jwksUrl, issuer })).rejects.toThrow();
  });
});
