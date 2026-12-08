import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { createPostgresPool } from "@/server/db/pool";
import { PostgresUnitOfWork } from "@/server/db/unit-of-work";
import { verifySupabaseAccessToken, type VerifiedIdentity } from "@/security/supabase-jwt";

const subjectA = "11000000-0000-4000-8000-000000000001";
const subjectB = "11000000-0000-4000-8000-000000000002";
const issuerPath = "/auth/v1";

function assertMemoryHeadroom() {
  const output = execFileSync("memory_pressure", [], { encoding: "utf8" });
  const match = output.match(/System-wide memory free percentage:\s*(\d+)%/);
  if (!match || Number(match[1]) < 25) {
    throw new Error("Storage integration stopped by the 25% host memory guard.");
  }
}

let adminPool: ReturnType<typeof createPostgresPool>;
let appPool: ReturnType<typeof createPostgresPool>;
let uow: PostgresUnitOfWork;
let identityA: VerifiedIdentity;
let identityB: VerifiedIdentity;
let jwksServer: Server;

beforeAll(async () => {
  process.loadEnvFile("supabase/.env.local");
  process.loadEnvFile("supabase/.temp/.env.local.stack");
  const databaseUrl = process.env.DB_URL;
  const appDatabaseUrl = process.env.APP_DATABASE_URL;
  const issuerOrigin = process.env.SUPABASE_URL;
  if (!databaseUrl || !appDatabaseUrl || !issuerOrigin) {
    throw new Error("Entorno local aislado no preparado; ejecutar npm run db:env y db:provision.");
  }
  if (!databaseUrl.includes("127.0.0.1") && !databaseUrl.includes("localhost")) {
    throw new Error("FOUNDATION tests refuse a non-local database URL.");
  }

  adminPool = createPostgresPool(databaseUrl, 4);
  appPool = createPostgresPool(appDatabaseUrl, 1);
  uow = new PostgresUnitOfWork(appPool);

  await adminPool.query(`
    CREATE SCHEMA IF NOT EXISTS test_support;
    REVOKE ALL ON SCHEMA test_support FROM PUBLIC;
    GRANT USAGE ON SCHEMA test_support TO authenticated;
    CREATE TABLE IF NOT EXISTS test_support.foundation_probe (
      id uuid PRIMARY KEY,
      owner_subject uuid NOT NULL,
      payload text NOT NULL
    );
    ALTER TABLE test_support.foundation_probe ENABLE ROW LEVEL SECURITY;
    ALTER TABLE test_support.foundation_probe FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS foundation_probe_owner ON test_support.foundation_probe;
    CREATE POLICY foundation_probe_owner ON test_support.foundation_probe
      FOR ALL TO authenticated
      USING (owner_subject = (SELECT auth.uid()))
      WITH CHECK (owner_subject = (SELECT auth.uid()));
    GRANT SELECT, INSERT ON test_support.foundation_probe TO authenticated;
    TRUNCATE test_support.foundation_probe;
  `);

  const keys = await generateKeyPair("ES256");
  const jwk = (await exportJWK(keys.publicKey)) as JWK;
  Object.assign(jwk, { kid: "foundation-test-key", alg: "ES256", use: "sig" });
  jwksServer = createServer((request, response) => {
    if (request.url === "/jwks.json") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => jwksServer.listen(0, "127.0.0.1", resolve));
  const address = jwksServer.address();
  if (!address || typeof address === "string") throw new Error("No se obtuvo puerto de JWKS");
  const testIssuer = `http://127.0.0.1:${address.port}${issuerPath}`;
  const jwksUrl = `http://127.0.0.1:${address.port}/jwks.json`;

  async function identity(subject: string, userMetadata?: Record<string, unknown>) {
    const signed = await new SignJWT({ role: "authenticated", user_metadata: userMetadata ?? {} })
      .setProtectedHeader({ alg: "ES256", kid: "foundation-test-key" })
      .setIssuer(testIssuer)
      .setAudience("authenticated")
      .setSubject(subject)
      .setIssuedAt()
      .setExpirationTime("2m")
      .sign(keys.privateKey);
    return verifySupabaseAccessToken(signed, {
      jwksUrl,
      issuer: testIssuer,
      audience: "authenticated",
    });
  }

  identityA = await identity(subjectA, { role: "OFFICER" });
  identityB = await identity(subjectB);
});

afterAll(async () => {
  if (adminPool) await adminPool.query("DROP SCHEMA IF EXISTS test_support CASCADE");
  if (appPool) await appPool.end();
  if (adminPool) await adminPool.end();
  if (jwksServer) await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
});

describe("Foundation PostgreSQL and Storage", () => {
  it("FOUNDATION-04 connects to the isolated PostgreSQL stack", async () => {
    const result = await adminPool.query<{ version: string }>("SELECT version() AS version");
    expect(result.rows[0]?.version).toContain("PostgreSQL");
  });

  it("FOUNDATION-05 commits an authorized transaction and shares one client", async () => {
    const probeId = randomUUID();
    const result = await uow.runAsUser(identityA, async (transaction) =>
      transaction.query<{ id: string; current_user: string }>(
        `INSERT INTO test_support.foundation_probe (id, owner_subject, payload)
         VALUES ($1, $2, $3) RETURNING id, current_user`,
        [probeId, identityA.subject, "commit-fixture"],
      ),
    );
    expect(result.rows[0]?.id).toBe(probeId);
    expect(result.rows[0]?.current_user).toBe("authenticated");
    const persisted = await adminPool.query(
      "SELECT 1 FROM test_support.foundation_probe WHERE id = $1",
      [probeId],
    );
    expect(persisted.rowCount).toBe(1);
  });

  it("FOUNDATION-06 rolls back writes after a later error", async () => {
    const probeId = randomUUID();
    await expect(
      uow.runAsUser(identityA, async (transaction) => {
        await transaction.query(
          `INSERT INTO test_support.foundation_probe (id, owner_subject, payload)
           VALUES ($1, $2, $3)`,
          [probeId, identityA.subject, "rollback-fixture"],
        );
        await transaction.query("SELECT 1 AS another_write_boundary");
        throw new Error("forced_after_two_transaction_steps");
      }),
    ).rejects.toThrow("forced_after_two_transaction_steps");
    const persisted = await adminPool.query(
      "SELECT 1 FROM test_support.foundation_probe WHERE id = $1",
      [probeId],
    );
    expect(persisted.rowCount).toBe(0);
  });

  it("FOUNDATION-07 isolates two citizens with RLS even if editable metadata claims Officer", async () => {
    const personRowsA = await uow.runAsUser(identityA, (transaction) =>
      transaction.query<{ id: string }>("SELECT id FROM public.persons ORDER BY id"),
    );
    const personRowsB = await uow.runAsUser(identityB, (transaction) =>
      transaction.query<{ id: string }>("SELECT id FROM public.persons ORDER BY id"),
    );
    expect(personRowsA.rows.map((row) => row.id)).toEqual([
      "20000000-0000-4000-8000-000000000001",
      "20000000-0000-4000-8000-000000000003",
    ]);
    expect(personRowsB.rows.map((row) => row.id)).toEqual(["20000000-0000-4000-8000-000000000002"]);
  });

  it("FOUNDATION-08 reuses a connection without leaking transaction claims", async () => {
    const backendA = await uow.runAsUser(identityA, async (transaction) => {
      const result = await transaction.query<{ backend: number; subject: string }>(
        "SELECT pg_backend_pid() AS backend, auth.uid()::text AS subject",
      );
      return result.rows[0];
    });
    const outsideTransaction = await appPool.query<{
      backend: number;
      current_user: string;
      claims: string | null;
    }>(
      "SELECT pg_backend_pid() AS backend, current_user, current_setting('request.jwt.claims', true) AS claims",
    );
    const backendB = await uow.runAsUser(identityB, async (transaction) => {
      const result = await transaction.query<{ backend: number; subject: string }>(
        "SELECT pg_backend_pid() AS backend, auth.uid()::text AS subject",
      );
      return result.rows[0];
    });
    expect(backendA?.backend).toBe(outsideTransaction.rows[0]?.backend);
    expect(backendB?.backend).toBe(outsideTransaction.rows[0]?.backend);
    expect(outsideTransaction.rows[0]?.current_user).toBe("app_runtime");
    expect(outsideTransaction.rows[0]?.claims).toBeFalsy();
    expect(backendA?.subject).toBe(subjectA);
    expect(backendB?.subject).toBe(subjectB);
  });

  it("FOUNDATION-09 denies role escalation and verifies least privilege", async () => {
    await expect(
      uow.runAsUser(identityA, async (transaction) =>
        transaction.query("SET LOCAL ROLE service_role"),
      ),
    ).rejects.toThrow();
    const role = await adminPool.query<{
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
    }>(
      `SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole
       FROM pg_roles WHERE rolname = 'app_runtime'`,
    );
    expect(role.rows[0]).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolcreaterole: false,
    });
  });

  it("FOUNDATION-10 does not expose the public Data API or anon table grants", async () => {
    process.loadEnvFile("supabase/.temp/.env.local.stack");
    const apiUrl = process.env.SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY;
    expect(apiUrl).toBeTruthy();
    expect(anonKey).toBeTruthy();
    const response = await fetch(`${apiUrl}/rest/v1/persons?select=id`, {
      headers: { apikey: anonKey ?? "" },
    });
    expect(response.status).not.toBe(200);
    const grants = await adminPool.query<{ has_select: boolean }>(
      "SELECT has_table_privilege('anon', 'public.persons', 'SELECT') AS has_select",
    );
    expect(grants.rows[0]?.has_select).toBe(false);
  });

  it("FOUNDATION-11 enforces the normalized document unique key under concurrent writes", async () => {
    const personA = randomUUID();
    const personB = randomUUID();
    const document = `FAKE-${randomUUID().slice(0, 30)}`;
    await adminPool.query(
      `INSERT INTO public.persons (id, person_kind, display_name)
       VALUES ($1, 'NATURAL', 'FIXTURE CONCURRENCIA A'), ($2, 'NATURAL', 'FIXTURE CONCURRENCIA B')`,
      [personA, personB],
    );
    const writes = await Promise.allSettled([
      adminPool.query(
        "INSERT INTO public.person_documents (person_id, document_type, normalized_number) VALUES ($1, 'OTHER', $2)",
        [personA, document],
      ),
      adminPool.query(
        "INSERT INTO public.person_documents (person_id, document_type, normalized_number) VALUES ($1, 'OTHER', $2)",
        [personB, document],
      ),
    ]);
    expect(writes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = writes.find((result) => result.status === "rejected");
    expect(rejected?.status).toBe("rejected");
    if (rejected?.status === "rejected") expect(rejected.reason.code).toBe("23505");
  });

  it("FOUNDATION-12 enforces private Storage upload, read, denial and signed URL", async () => {
    assertMemoryHeadroom();
    process.loadEnvFile("supabase/.env.local");
    process.loadEnvFile("supabase/.temp/.env.local.stack");
    const apiUrl = process.env.SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY;
    const jwtSecret = process.env.SUPABASE_JWT_SECRET;
    if (!apiUrl || !anonKey || !jwtSecret) throw new Error("Local Storage test config is missing.");

    async function storageToken(subject: string) {
      return new SignJWT({ role: "authenticated" })
        .setProtectedHeader({ alg: "HS256", typ: "JWT" })
        .setIssuer("supabase")
        .setAudience("authenticated")
        .setSubject(subject)
        .setIssuedAt()
        .setExpirationTime("2m")
        .sign(new TextEncoder().encode(jwtSecret));
    }

    const applicationId = randomUUID();
    const attachmentId = randomUUID();
    const storageBody = Buffer.from("%PDF-1.7\n% synthetic storage test\n%%EOF");
    const ownerFixture = await adminPool.query<{
      identity_id: string;
      person_id: string;
    }>(
      `SELECT auth_id.id AS identity_id, grant_row.person_id
       FROM public.auth_identities auth_id
       JOIN public.account_person_authorizations grant_row
         ON grant_row.auth_identity_id = auth_id.id
       WHERE auth_id.auth_subject = $1 AND auth_id.status = 'ACTIVE'
         AND grant_row.basis = 'SELF' AND grant_row.status = 'ACTIVE'
       LIMIT 1`,
      [subjectA],
    );
    expect(ownerFixture.rowCount).toBe(1);
    const fixtureOwner = ownerFixture.rows[0];
    if (!fixtureOwner) throw new Error("Storage test owner fixture is unavailable.");
    await adminPool.query(
      `INSERT INTO public.applications (
         id, applicant_person_id, submitted_by_identity_id, administrative_state,
         obligation_state, reconciliation_state
       ) VALUES ($1, $2, $3, 'DRAFT', 'NOT_CREATED', 'NOT_STARTED')`,
      [applicationId, fixtureOwner.person_id, fixtureOwner.identity_id],
    );
    const key = `${subjectA}/${applicationId}/${attachmentId}.pdf`;
    await adminPool.query(
      `INSERT INTO public.attachments (
         id, application_id, storage_key, size_bytes, media_type,
         lifecycle_state, upload_state
       ) VALUES ($1, $2, $3, $4, 'application/pdf', 'DRAFT', 'PENDING_UPLOAD')`,
      [attachmentId, applicationId, key, storageBody.length],
    );
    const objectUrl = `${apiUrl}/storage/v1/object/case-attachments/${key}`;
    const headersA = {
      apikey: anonKey,
      Authorization: `Bearer ${await storageToken(subjectA)}`,
      "Content-Type": "application/pdf",
    };
    const upload = await fetch(objectUrl, {
      method: "POST",
      headers: { ...headersA, "x-upsert": "false" },
      body: storageBody,
    });
    expect(upload.status).toBeLessThan(300);
    assertMemoryHeadroom();

    const ownRead = await fetch(objectUrl, { headers: headersA });
    expect(ownRead.status).toBe(200);
    expect(await ownRead.text()).toContain("synthetic storage test");

    const otherRead = await fetch(objectUrl, {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${await storageToken(subjectB)}`,
      },
    });
    expect(otherRead.status).not.toBe(200);

    const signed = await fetch(`${apiUrl}/storage/v1/object/sign/case-attachments/${key}`, {
      method: "POST",
      headers: { ...headersA, "Content-Type": "application/json" },
      body: JSON.stringify({ expiresIn: 60 }),
    });
    expect(signed.status).toBe(200);
    const signedBody = (await signed.json()) as { signedURL?: string };
    expect(signedBody.signedURL).toBeTruthy();
    const signedUrl = new URL(signedBody.signedURL ?? "", apiUrl);
    if (
      signedUrl.origin === new URL(apiUrl).origin &&
      !signedUrl.pathname.startsWith("/storage/v1/")
    ) {
      signedUrl.pathname = `/storage/v1${signedUrl.pathname.startsWith("/") ? "" : "/"}${signedUrl.pathname}`;
    }
    const signedRead = await fetch(signedUrl, { headers: { apikey: anonKey } });
    expect(
      signedRead.status,
      `Storage returned ${signedRead.status} for ${signedUrl.pathname}`,
    ).toBe(200);
    assertMemoryHeadroom();
  });
});
