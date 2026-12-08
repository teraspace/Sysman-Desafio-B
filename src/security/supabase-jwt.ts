import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type JWTPayload } from "jose";
import { z } from "zod";

const claimsSchema = z
  .object({
    sub: z.string().uuid(),
    role: z.literal("authenticated"),
    email: z.string().email().optional(),
    email_verified: z.boolean().optional(),
  })
  .passthrough();

export type VerifiedIdentity = Readonly<{
  subject: string;
  claims: JWTPayload & {
    sub: string;
    role: "authenticated";
    email?: string;
    email_verified?: boolean;
  };
}>;

const verifiedIdentities = new WeakSet<object>();

export async function verifySupabaseAccessToken(
  token: string,
  config: {
    jwksUrl: string;
    issuer: string;
    audience?: string;
    authUrl?: string;
    anonKey?: string;
    allowSymmetricLookup?: boolean;
  },
): Promise<VerifiedIdentity> {
  const header = decodeProtectedHeader(token);
  if (header.alg === "HS256" && config.allowSymmetricLookup && config.authUrl && config.anonKey) {
    const response = await fetch(`${config.authUrl.replace(/\/$/, "")}/auth/v1/user`, {
      headers: { apikey: config.anonKey, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(2_500),
    });
    if (!response.ok) throw new Error("invalid_token");
    const user = (await response.json()) as {
      id?: unknown;
      email?: unknown;
      email_confirmed_at?: unknown;
      confirmed_at?: unknown;
    };
    const subject = z.string().uuid().parse(user.id);
    if (
      (user.email_confirmed_at == null && user.confirmed_at == null) ||
      typeof user.email !== "string"
    )
      throw new Error("email_not_confirmed");
    const claims = claimsSchema.parse({
      sub: subject,
      role: "authenticated",
      email: user.email,
      email_verified: true,
    });
    const identity = Object.freeze({ subject, claims }) as VerifiedIdentity;
    verifiedIdentities.add(identity);
    return identity;
  }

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
