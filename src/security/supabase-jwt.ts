import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { z } from "zod";

const claimsSchema = z
  .object({
    sub: z.string().uuid(),
    role: z.literal("authenticated"),
  })
  .passthrough();

export type VerifiedIdentity = Readonly<{
  subject: string;
  claims: JWTPayload & { sub: string; role: "authenticated" };
}>;

const verifiedIdentities = new WeakSet<object>();

export async function verifySupabaseAccessToken(
  token: string,
  config: { jwksUrl: string; issuer: string; audience?: string },
): Promise<VerifiedIdentity> {
  const jwks = createRemoteJWKSet(new URL(config.jwksUrl), { timeoutDuration: 3_000 });
  const { payload } = await jwtVerify(token, jwks, {
    algorithms: ["ES256", "RS256"],
    issuer: config.issuer,
    audience: config.audience ?? "authenticated",
  });
  const claims = claimsSchema.parse(payload);
  const identity = Object.freeze({ subject: claims.sub, claims }) as VerifiedIdentity;
  verifiedIdentities.add(identity);
  return identity;
}

export function assertVerifiedIdentity(value: VerifiedIdentity): void {
  if (!verifiedIdentities.has(value)) {
    throw new Error("Unit of Work requiere una identidad JWT verificada por el servidor");
  }
}
