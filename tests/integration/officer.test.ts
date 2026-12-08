import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createPostgresPool } from "@/server/db/pool";
import { PostgresUnitOfWork } from "@/server/db/unit-of-work";
import { verifySupabaseAccessToken, type VerifiedIdentity } from "@/security/supabase-jwt";
import worker from "@/worker/index";

type LocalUser = {
  subject: string;
  token: string;
  identityId: string;
  personId: string;
  supabase: SupabaseClient;
};
type AppFixture = {
  id: string;
  folio: string | null;
  state: string;
  propertySource: "CATALOG" | "MANUAL";
};
type PayloadResponse = {
  error?: string;
  message?: string;
  item?: Record<string, unknown>;
  items?: unknown[];
  [key: string]: unknown;
};
type QueueItem = {
  application_id: string;
  administrative_state: string;
  assigned_officer_name: string | null;
};

const prefix = "m04-test";
const checks: Array<{ id: string; outcome: "PASS" | "FAIL" }> = [];
let adminPool: ReturnType<typeof createPostgresPool>;
let appPool: ReturnType<typeof createPostgresPool>;
let uow: PostgresUnitOfWork;
let apiUrl: string;
let anonKey: string;
let databaseUrl: string;
let appDatabaseUrl: string;
let citizen: LocalUser;
let citizenTwo: LocalUser;
let officer: LocalUser;
let officerTwo: LocalUser;
let workerEnv: {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  HYPERDRIVE: { connectionString: string };
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_ALLOW_HS256_LOOKUP: string;
};

function assertMemoryHeadroom() {
  const output = execFileSync("memory_pressure", [], { encoding: "utf8" });
  const match = output.match(/System-wide memory free percentage:\s*(\d+)%/);
  if (!match || Number(match[1]) < 25) {
    throw new Error("MISSION_04 integration stopped by the 25% host memory guard.");
  }
}

function record(id: string) {
  checks.push({ id, outcome: "PASS" });
}

async function createLocalUser(name: string, role: "CITIZEN" | "OFFICER"): Promise<LocalUser> {
  const supabase = createClient(apiUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const email = `${prefix}-${name}-${randomUUID()}@example.test`;
  const password = `LocalOnly-${randomUUID()}-Aa9!`;
  const signup = await supabase.auth.signUp({ email, password });
  if (signup.error || !signup.data.user || !signup.data.session) {
    throw new Error(
      `Local synthetic account provisioning failed (${signup.error?.status ?? "no-session"}).`,
    );
  }
  const subject = signup.data.user.id;
  const identityId = randomUUID();
  const personId = randomUUID();
  await adminPool.query("BEGIN");
  try {
    await adminPool.query(
      `INSERT INTO public.auth_identities (id, auth_subject, identity_kind, status)
       VALUES ($1, $2, 'HUMAN', 'ACTIVE')`,
      [identityId, subject],
    );
    await adminPool.query(
      `INSERT INTO public.persons (id, person_kind, display_name, created_by_auth_subject)
       VALUES ($1, 'NATURAL', $2, $3)`,
      [
        personId,
        role === "OFFICER" ? `Funcionario sintético ${name}` : `Ciudadano sintético ${name}`,
        subject,
      ],
    );
    await adminPool.query(
      `INSERT INTO public.account_person_authorizations
         (auth_identity_id, person_id, basis, status)
       VALUES ($1, $2, $3, 'ACTIVE')`,
      [identityId, personId, role === "OFFICER" ? "OFFICER_ASSIGNMENT" : "SELF"],
    );
    if (role === "OFFICER") {
      await adminPool.query(
        `INSERT INTO public.officer_scope_assignments (auth_identity_id, municipal_scope_code, status)
         VALUES ($1, 'MOSQUERA', 'ACTIVE')`,
        [identityId],
      );
    }
    await adminPool.query("COMMIT");
  } catch (error) {
    await adminPool.query("ROLLBACK");
    throw error;
  }
  return {
    subject,
    token: signup.data.session.access_token,
    identityId,
    personId,
    supabase,
  };
}

async function callApi(
  token: string,
  path: string,
  options: { method?: string; body?: unknown; key?: string } = {},
): Promise<{ status: number; body: PayloadResponse }> {
  const response = await worker.fetch(
    new Request(`http://localhost/api/v1${path}`, {
      method: options.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(options.key ? { "Idempotency-Key": options.key } : {}),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    }),
    workerEnv,
  );
  return {
    status: response.status,
    body: (await response.json().catch(() => ({}))) as PayloadResponse,
  };
}

async function createApplication(
  options: {
    state?: "DRAFT" | "SUBMITTED" | "UNDER_REVIEW" | "APPROVED" | "REJECTED";
    payment?: "OPEN" | "SATISFIED" | "EXCEPTION";
    blockingDiscrepancy?: boolean;
    secondTransaction?: boolean;
    propertySource?: "CATALOG" | "MANUAL";
    assignedOfficer?: LocalUser;
    applicant?: LocalUser;
  } = {},
): Promise<AppFixture> {
  const state = options.state ?? "SUBMITTED";
  const propertySource = options.propertySource ?? "CATALOG";
  const payment = options.payment ?? (state === "DRAFT" ? "OPEN" : "OPEN");
  const applicant = options.applicant ?? citizen;
  const id = randomUUID();
  const suffix = id.replaceAll("-", "").slice(0, 10).toUpperCase();
  const folio = state === "DRAFT" ? null : `MOS-2026-M4-${suffix}`;
  const now = new Date();
  const startAt =
    state === "UNDER_REVIEW" || state === "APPROVED" || state === "REJECTED" ? now : null;
  const resolutionAt = state === "APPROVED" || state === "REJECTED" ? now : null;
  await adminPool.query("BEGIN");
  try {
    await adminPool.query(
      `INSERT INTO public.applications (
        id, applicant_person_id, submitted_by_identity_id, local_folio,
        administrative_state, obligation_state, reconciliation_state,
        submitted_at, review_started_at, reviewed_at, resolved_at, review_assigned_identity_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        id,
        applicant.personId,
        applicant.identityId,
        folio,
        state,
        state === "DRAFT" ? "NOT_CREATED" : payment,
        state === "DRAFT" ? "NOT_STARTED" : "PENDING",
        state === "DRAFT" ? null : now,
        startAt,
        resolutionAt,
        resolutionAt,
        startAt ? (options.assignedOfficer ?? officer).identityId : null,
      ],
    );
    await adminPool.query(
      `INSERT INTO public.property_snapshots
         (application_id, source, address, cadastral_code, registry_number, source_state, captured_at, other_identifier)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        propertySource,
        `Calle sintética ${suffix}, Mosquera`,
        propertySource === "CATALOG"
          ? suffix
              .replace(/[A-F]/g, (digit) => String(Number.parseInt(digit, 16) % 10))
              .padStart(25, "0")
              .slice(-25)
          : null,
        propertySource === "CATALOG" ? null : `M4-MATRICULA-${suffix}`,
        propertySource === "CATALOG" ? "VERIFIED" : "PENDING_VERIFICATION",
        now,
        propertySource === "MANUAL" ? `M4-${suffix}` : null,
      ],
    );
    await adminPool.query(
      `INSERT INTO public.applicant_snapshots (application_id, display_name, document_type, document_number, captured_at)
       VALUES ($1, 'Ciudadano sintético de caracterización', 'OTHER', $2, $3)`,
      [id, `M4-DOC-${suffix}`, now],
    );
    await adminPool.query(
      `INSERT INTO public.applicant_relation_declarations
         (application_id, declared_relation, statement_version, declared_at, truth_confirmed)
       VALUES ($1, 'OWNER', 'test-v1', $2, true)`,
      [id, now],
    );
    await adminPool.query(
      `INSERT INTO public.application_details
         (application_id, property_type, current_use, modification_type, description,
          existing_area_m2, intervention_area_m2, affects_structure, changes_built_area, justification)
       VALUES ($1, 'Residencial', 'Vivienda', 'remodeling', 'Intervención sintética de prueba', 80, 10, false, false, 'Fixture ficticio')`,
      [id],
    );
    if (state !== "DRAFT") {
      await adminPool.query(
        `INSERT INTO public.municipal_case_references (application_id, sync_state)
         VALUES ($1, 'PENDING')`,
        [id],
      );
      await adminPool.query(
        `INSERT INTO public.administrative_actions
           (application_id, actor_identity_id, action, from_state, to_state, reason, occurred_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          id,
          state === "UNDER_REVIEW" || state === "APPROVED" || state === "REJECTED"
            ? (options.assignedOfficer ?? officer).identityId
            : applicant.identityId,
          state === "UNDER_REVIEW"
            ? "START_REVIEW"
            : state === "APPROVED"
              ? "APPROVE"
              : state === "REJECTED"
                ? "REJECT"
                : "SUBMIT",
          state === "UNDER_REVIEW" || state === "APPROVED" || state === "REJECTED"
            ? "SUBMITTED"
            : "DRAFT",
          state,
          state === "REJECTED" ? "Motivo sintético de fixture" : null,
          now,
        ],
      );
      await adminPool.query(
        `INSERT INTO public.payment_obligations
           (application_id, amount_cop, currency, satisfaction_state, satisfied_at)
         VALUES ($1, 50000, 'COP', $2, $3)`,
        [id, payment, payment === "SATISFIED" ? now : null],
      );
      if (payment === "SATISFIED") {
        const txId = randomUUID();
        await adminPool.query(
          `INSERT INTO public.payment_transactions
             (id, obligation_id, provider, external_transaction_id, amount_cop, currency,
              provider_status, classification, applied_to_obligation, received_at,
              payment_reference, confirmed_at)
           SELECT $1, obligation.id, 'SYNTHETIC', $2, 50000, 'COP', 'SUCCEEDED',
             'EXACT_VALID', true, $3, obligation.payment_reference, $3
           FROM public.payment_obligations obligation WHERE obligation.application_id = $4`,
          [txId, `m4-valid-${suffix}`, now, id],
        );
        if (options.secondTransaction) {
          const secondId = randomUUID();
          await adminPool.query(
            `INSERT INTO public.payment_transactions
               (id, obligation_id, provider, external_transaction_id, amount_cop, currency,
                provider_status, classification, applied_to_obligation, received_at,
                payment_reference, confirmed_at)
             SELECT $1, obligation.id, 'SYNTHETIC', $2, 50000, 'COP', 'SUCCEEDED',
               'DIFFERENT_TRANSACTION', false, $3, obligation.payment_reference, $3
             FROM public.payment_obligations obligation WHERE obligation.application_id = $4`,
            [secondId, `m4-second-${suffix}`, now, id],
          );
          await adminPool.query(
            `INSERT INTO public.financial_discrepancies
               (obligation_id, payment_transaction_id, kind, state)
             VALUES ((SELECT id FROM public.payment_obligations WHERE application_id = $1), $2, 'SECOND_TRANSACTION', 'OPEN')`,
            [id, secondId],
          );
        }
        if (options.blockingDiscrepancy) {
          const partialId = randomUUID();
          await adminPool.query(
            `INSERT INTO public.payment_transactions
               (id, obligation_id, provider, external_transaction_id, amount_cop, currency,
                provider_status, classification, applied_to_obligation, received_at,
                payment_reference, confirmed_at)
             SELECT $1, obligation.id, 'SYNTHETIC', $2, 25000, 'COP', 'SUCCEEDED',
               'PARTIAL', false, $3, obligation.payment_reference, $3
             FROM public.payment_obligations obligation WHERE obligation.application_id = $4`,
            [partialId, `m4-partial-${suffix}`, now, id],
          );
          await adminPool.query(
            `INSERT INTO public.financial_discrepancies
               (obligation_id, payment_transaction_id, kind, state)
             VALUES ((SELECT id FROM public.payment_obligations WHERE application_id = $1), $2, 'PARTIAL', 'OPEN')`,
            [id, partialId],
          );
        }
      }
    }
    await adminPool.query("COMMIT");
  } catch (error) {
    await adminPool.query("ROLLBACK");
    throw error;
  }
  return { id, folio, state, propertySource };
}

function validReview(propertySource: "CATALOG" | "MANUAL" = "CATALOG", complete = true) {
  return {
    identity_result: complete ? "SATISFACTORY" : "PENDING",
    relation_result: "SATISFACTORY",
    representation_result: "NOT_APPLICABLE",
    property_result: "SATISFACTORY",
    intervention_result: "SATISFACTORY",
    evidence_result: complete ? "SATISFACTORY" : "PENDING",
    manual_property_result: propertySource === "MANUAL" ? "PENDING" : "NOT_APPLICABLE",
    observations: null,
  };
}

async function setCompleteReview(
  application: AppFixture,
  propertySource = application.propertySource,
) {
  const result = await callApi(
    officer.token,
    `/officer/applications/${application.id}/property-review`,
    {
      method: "POST",
      key: randomUUID(),
      body: {
        ...validReview(propertySource, true),
        ...(propertySource === "MANUAL" ? { manual_property_result: "SATISFACTORY" } : {}),
      },
    },
  );
  expect(result.status).toBe(200);
  return result;
}

async function stateOf(id: string) {
  const result = await adminPool.query<{
    administrative_state: string;
    review_started_at: string | null;
    reviewed_at: string | null;
    resolved_at: string | null;
    review_assigned_identity_id: string | null;
  }>(
    `SELECT administrative_state, review_started_at, reviewed_at, resolved_at, review_assigned_identity_id
      FROM public.applications WHERE id = $1`,
    [id],
  );
  return result.rows[0];
}

async function actionCount(id: string, action: string) {
  const result = await adminPool.query<{ count: string }>(
    "SELECT count(*)::text AS count FROM public.administrative_actions WHERE application_id = $1 AND action = $2",
    [id, action],
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function effectCounts(id: string) {
  const result = await adminPool.query<{ actions: string; notifications: string; outbox: string }>(
    `SELECT
       (SELECT count(*)::text FROM public.administrative_actions WHERE application_id = $1 AND action IN ('START_REVIEW','APPROVE','REJECT')) AS actions,
       (SELECT count(*)::text FROM public.notifications WHERE application_id = $1 AND notification_type IN ('APPLICATION_REVIEW_STARTED','APPLICATION_APPROVED','APPLICATION_REJECTED')) AS notifications,
       (SELECT count(*)::text FROM public.outbox_events WHERE application_id = $1 AND event_type IN ('APPLICATION_REVIEW_STARTED','APPLICATION_APPROVED','APPLICATION_REJECTED')) AS outbox`,
    [id],
  );
  return result.rows[0];
}

beforeAll(async () => {
  assertMemoryHeadroom();
  process.loadEnvFile("supabase/.env.local");
  process.loadEnvFile("supabase/.temp/.env.local.stack");
  apiUrl = process.env.SUPABASE_URL ?? "";
  anonKey = process.env.SUPABASE_ANON_KEY ?? "";
  databaseUrl = process.env.DB_URL ?? "";
  appDatabaseUrl = process.env.APP_DATABASE_URL ?? "";
  if (!apiUrl || !anonKey || !databaseUrl || !appDatabaseUrl) {
    throw new Error("MISSION_04 requires the existing local B environment prepared by M2/M3.");
  }
  const db = new URL(databaseUrl);
  const appDb = new URL(appDatabaseUrl);
  if (
    db.hostname !== "127.0.0.1" ||
    db.port !== "23512" ||
    appDb.hostname !== "127.0.0.1" ||
    appDb.port !== "23512"
  ) {
    throw new Error(
      "MISSION_04 refuses any database outside the local B instance at 127.0.0.1:23512.",
    );
  }
  adminPool = createPostgresPool(databaseUrl, 2);
  appPool = createPostgresPool(appDatabaseUrl, 2);
  uow = new PostgresUnitOfWork(appPool);
  workerEnv = {
    ASSETS: { fetch: async () => new Response("not_used", { status: 404 }) },
    HYPERDRIVE: { connectionString: appDatabaseUrl },
    SUPABASE_URL: apiUrl,
    SUPABASE_ANON_KEY: anonKey,
    SUPABASE_ALLOW_HS256_LOOKUP: "true",
  };
  citizen = await createLocalUser("citizen", "CITIZEN");
  citizenTwo = await createLocalUser("citizen-two", "CITIZEN");
  officer = await createLocalUser("officer-one", "OFFICER");
  officerTwo = await createLocalUser("officer-two", "OFFICER");
});

beforeEach(assertMemoryHeadroom);

afterAll(async () => {
  if (adminPool) await adminPool.end();
  if (appPool) await appPool.end();
  if (checks.length) {
    mkdirSync("evidence/officer/2026-12-08", { recursive: true });
    writeFileSync(
      "evidence/officer/2026-12-08/api-tests.json",
      `${JSON.stringify(
        {
          mission: "MISSION_04_OFFICER",
          observed_at_utc: new Date().toISOString(),
          target: "local Supabase/PostgreSQL B on 127.0.0.1:23512",
          fixture_accounts: "synthetic local Auth users; credentials and tokens omitted",
          scenarios: checks,
        },
        null,
        2,
      )}\n`,
      { mode: 0o644 },
    );
  }
});

describe("MISSION_04 OFFICER-01..24 against local API and PostgreSQL", () => {
  it("OFFICER-01 authorized officer enters the backoffice", async () => {
    const result = await callApi(officer.token, "/officer/session");
    expect(result.status).toBe(200);
    expect(result.body.role).toBe("OFFICER");
    expect(result.body.municipal_scope_code).toBe("MOSQUERA");
    record("OFFICER-01");
  });

  it("OFFICER-02 citizen is denied backoffice session", async () => {
    const result = await callApi(citizen.token, "/officer/session");
    expect(result.status).toBe(403);
    record("OFFICER-02");
  });

  it("OFFICER-03 citizen cannot start, approve or reject through the API", async () => {
    const fixture = await createApplication({ state: "UNDER_REVIEW", payment: "SATISFIED" });
    const start = await callApi(citizen.token, `/officer/applications/${fixture.id}/review`, {
      method: "POST",
      key: randomUUID(),
    });
    const approve = await callApi(citizen.token, `/officer/applications/${fixture.id}/approve`, {
      method: "POST",
      key: randomUUID(),
      body: {},
    });
    const reject = await callApi(citizen.token, `/officer/applications/${fixture.id}/reject`, {
      method: "POST",
      key: randomUUID(),
      body: { reason: "No aplica" },
    });
    expect([start.status, approve.status, reject.status]).toEqual([403, 403, 403]);
    expect((await stateOf(fixture.id))?.administrative_state).toBe("UNDER_REVIEW");
    record("OFFICER-03");
  });

  it("OFFICER-04 queue and direct RLS omit Citizen drafts", async () => {
    const draft = await createApplication({ state: "DRAFT" });
    const filed = await createApplication({ payment: "OPEN" });
    const queue = await callApi(officer.token, "/officer/applications?page=1&page_size=50");
    expect(queue.status).toBe(200);
    expect(queue.body.items?.some((item) => (item as QueueItem).application_id === filed.id)).toBe(
      true,
    );
    expect(queue.body.items?.some((item) => (item as QueueItem).application_id === draft.id)).toBe(
      false,
    );
    const direct = await uow.runAsUser(await verifiedIdentity(officer.token), (tx) =>
      tx.query("SELECT id FROM public.applications WHERE id = $1", [draft.id]),
    );
    expect(direct.rowCount).toBe(0);
    record("OFFICER-04");
  });

  it("OFFICER-05 search and state filter return scoped matches", async () => {
    const fixture = await createApplication({ payment: "OPEN" });
    const byFolio = await callApi(
      officer.token,
      `/officer/applications?q=${encodeURIComponent(fixture.folio ?? "")}`,
    );
    const byState = await callApi(
      officer.token,
      "/officer/applications?state=SUBMITTED&page=1&page_size=50",
    );
    expect(byFolio.status).toBe(200);
    expect(byFolio.body.items?.map((item) => (item as QueueItem).application_id)).toContain(
      fixture.id,
    );
    expect(
      byState.body.items?.every((item) => (item as QueueItem).administrative_state === "SUBMITTED"),
    ).toBe(true);
    record("OFFICER-05");
  });

  it("OFFICER-06 opening detail does not change state or add action", async () => {
    const fixture = await createApplication({ payment: "OPEN" });
    const before = await actionCount(fixture.id, "START_REVIEW");
    const detail = await callApi(officer.token, `/officer/applications/${fixture.id}`);
    expect(detail.status).toBe(200);
    expect((await stateOf(fixture.id))?.administrative_state).toBe("SUBMITTED");
    expect(await actionCount(fixture.id, "START_REVIEW")).toBe(before);
    record("OFFICER-06");
  });

  it("OFFICER-07 officer receives a short-lived signed URL for an authorized attachment", async () => {
    const fixture = await createApplication({ state: "DRAFT" });
    const attachmentId = randomUUID();
    const storageKey = `${citizen.subject}/${fixture.id}/${attachmentId}.pdf`;
    await adminPool.query(
      `INSERT INTO public.attachments (id, application_id, storage_key, size_bytes, media_type, lifecycle_state, file_name, upload_state)
       VALUES ($1, $2, $3, 40, 'application/pdf', 'DRAFT', 'synthetic.pdf', 'PENDING_UPLOAD')`,
      [attachmentId, fixture.id, storageKey],
    );
    const file = Buffer.from("%PDF-1.4\n% synthetic M4 attachment\n%%EOF\n");
    const uploaded = await citizen.supabase.storage
      .from("case-attachments")
      .upload(storageKey, new Blob([file], { type: "application/pdf" }), {
        contentType: "application/pdf",
        upsert: false,
      });
    expect(uploaded.error).toBeNull();
    const submittedAt = new Date();
    await adminPool.query("BEGIN");
    try {
      await adminPool.query(
        "UPDATE public.applications SET local_folio=$2, administrative_state='SUBMITTED', obligation_state='OPEN', reconciliation_state='PENDING', submitted_at=$3 WHERE id=$1",
        [fixture.id, `MOS-2026-M4-FILE-${fixture.id.slice(0, 8)}`, submittedAt],
      );
      await adminPool.query(
        "UPDATE public.attachments SET lifecycle_state='FROZEN', upload_state='VALIDATED' WHERE id=$1",
        [attachmentId],
      );
      await adminPool.query(
        "INSERT INTO public.payment_obligations (application_id, amount_cop, currency, satisfaction_state) VALUES ($1,50000,'COP','OPEN')",
        [fixture.id],
      );
      await adminPool.query(
        "INSERT INTO public.administrative_actions (application_id, actor_identity_id, action, from_state, to_state, occurred_at) VALUES ($1,$2,'SUBMIT','DRAFT','SUBMITTED',$3)",
        [fixture.id, citizen.identityId, submittedAt],
      );
      await adminPool.query("COMMIT");
    } catch (error) {
      await adminPool.query("ROLLBACK");
      throw error;
    }
    const result = await callApi(
      officer.token,
      `/officer/applications/${fixture.id}/attachments/${attachmentId}/download`,
    );
    expect(result.status).toBe(200);
    expect(result.body.url).toContain("/storage/v1/object/sign/");
    expect(result.body.expires_in).toBe(60);
    record("OFFICER-07");
  });

  it("OFFICER-08 start review without valid applied payment is denied", async () => {
    const fixture = await createApplication({ payment: "OPEN" });
    const before = await actionCount(fixture.id, "START_REVIEW");
    const result = await callApi(officer.token, `/officer/applications/${fixture.id}/review`, {
      method: "POST",
      key: randomUUID(),
    });
    expect(result.status).toBe(422);
    expect((await stateOf(fixture.id))?.administrative_state).toBe("SUBMITTED");
    expect(await actionCount(fixture.id, "START_REVIEW")).toBe(before);
    record("OFFICER-08");
  });

  it("OFFICER-09 exact applied payment starts review and records actor/date", async () => {
    const fixture = await createApplication({ payment: "SATISFIED" });
    const result = await callApi(officer.token, `/officer/applications/${fixture.id}/review`, {
      method: "POST",
      key: randomUUID(),
    });
    const state = await stateOf(fixture.id);
    expect(result.status).toBe(200);
    expect(state?.administrative_state).toBe("UNDER_REVIEW");
    expect(state?.review_started_at).toBeTruthy();
    expect(state?.review_assigned_identity_id).toBe(officer.identityId);
    expect(await actionCount(fixture.id, "START_REVIEW")).toBe(1);
    const queue = await callApi(
      officer.token,
      `/officer/applications?q=${encodeURIComponent(fixture.folio ?? "")}`,
    );
    expect((queue.body.items?.[0] as QueueItem | undefined)?.assigned_officer_name).toMatch(
      /^Funcionario sintético/,
    );
    record("OFFICER-09");
  });

  it("OFFICER-10 a blocking financial discrepancy prevents review", async () => {
    const fixture = await createApplication({ payment: "SATISFIED", blockingDiscrepancy: true });
    const result = await callApi(officer.token, `/officer/applications/${fixture.id}/review`, {
      method: "POST",
      key: randomUUID(),
    });
    expect(result.status).toBe(422);
    expect((await stateOf(fixture.id))?.administrative_state).toBe("SUBMITTED");
    expect(await actionCount(fixture.id, "START_REVIEW")).toBe(0);
    record("OFFICER-10");
  });

  it("OFFICER-11 a second transaction does not invalidate the exact applied payment", async () => {
    const fixture = await createApplication({ payment: "SATISFIED", secondTransaction: true });
    const result = await callApi(officer.token, `/officer/applications/${fixture.id}/review`, {
      method: "POST",
      key: randomUUID(),
    });
    expect(result.status).toBe(200);
    expect((await stateOf(fixture.id))?.administrative_state).toBe("UNDER_REVIEW");
    record("OFFICER-11");
  });

  it("OFFICER-12 approval rejects a pending checklist", async () => {
    const fixture = await createApplication({ state: "UNDER_REVIEW", payment: "SATISFIED" });
    await callApi(officer.token, `/officer/applications/${fixture.id}/property-review`, {
      method: "POST",
      key: randomUUID(),
      body: validReview("CATALOG", false),
    });
    const result = await callApi(officer.token, `/officer/applications/${fixture.id}/approve`, {
      method: "POST",
      key: randomUUID(),
      body: {},
    });
    expect(result.status).toBe(422);
    expect((await stateOf(fixture.id))?.administrative_state).toBe("UNDER_REVIEW");
    record("OFFICER-12");
  });

  it("OFFICER-13 manual property without verification cannot be approved", async () => {
    const fixture = await createApplication({
      state: "UNDER_REVIEW",
      payment: "SATISFIED",
      propertySource: "MANUAL",
    });
    await callApi(officer.token, `/officer/applications/${fixture.id}/property-review`, {
      method: "POST",
      key: randomUUID(),
      body: validReview("MANUAL", true),
    });
    const result = await callApi(officer.token, `/officer/applications/${fixture.id}/approve`, {
      method: "POST",
      key: randomUUID(),
      body: {},
    });
    expect(result.status).toBe(422);
    expect((await stateOf(fixture.id))?.administrative_state).toBe("UNDER_REVIEW");
    record("OFFICER-13");
  });

  it("OFFICER-14 valid approval persists state, dates, actor and action", async () => {
    const fixture = await createApplication({ state: "UNDER_REVIEW", payment: "SATISFIED" });
    await setCompleteReview(fixture);
    const result = await callApi(officer.token, `/officer/applications/${fixture.id}/approve`, {
      method: "POST",
      key: randomUUID(),
      body: {},
    });
    const state = await stateOf(fixture.id);
    const action = await adminPool.query(
      "SELECT actor_identity_id, occurred_at FROM public.administrative_actions WHERE application_id=$1 AND action='APPROVE'",
      [fixture.id],
    );
    expect(result.status).toBe(200);
    expect(state?.administrative_state).toBe("APPROVED");
    expect(state?.reviewed_at).toBeTruthy();
    expect(state?.resolved_at).toBeTruthy();
    expect(action.rows[0]?.actor_identity_id).toBe(officer.identityId);
    record("OFFICER-14");
  });

  it("OFFICER-15 reject requires a nonblank reason", async () => {
    const fixture = await createApplication({ state: "UNDER_REVIEW", payment: "SATISFIED" });
    const result = await callApi(officer.token, `/officer/applications/${fixture.id}/reject`, {
      method: "POST",
      key: randomUUID(),
      body: { reason: "   " },
    });
    expect(result.status).toBe(422);
    expect((await stateOf(fixture.id))?.administrative_state).toBe("UNDER_REVIEW");
    record("OFFICER-15");
  });

  it("OFFICER-16 valid reject persists reason, dates, actor and action", async () => {
    const fixture = await createApplication({ state: "UNDER_REVIEW", payment: "SATISFIED" });
    const reason = "El soporte sintético no coincide con la relación declarada.";
    const result = await callApi(officer.token, `/officer/applications/${fixture.id}/reject`, {
      method: "POST",
      key: randomUUID(),
      body: { reason },
    });
    const state = await stateOf(fixture.id);
    const action = await adminPool.query(
      "SELECT actor_identity_id, reason FROM public.administrative_actions WHERE application_id=$1 AND action='REJECT'",
      [fixture.id],
    );
    expect(result.status).toBe(200);
    expect(state?.administrative_state).toBe("REJECTED");
    expect(state?.reviewed_at).toBeTruthy();
    expect(state?.resolved_at).toBeTruthy();
    expect(action.rows[0]).toEqual({ actor_identity_id: officer.identityId, reason });
    record("OFFICER-16");
  });

  it("OFFICER-17 invalid and terminal transitions are rejected", async () => {
    const draft = await createApplication({ state: "DRAFT" });
    const terminal = await createApplication({ state: "APPROVED", payment: "SATISFIED" });
    const draftResult = await callApi(officer.token, `/officer/applications/${draft.id}/review`, {
      method: "POST",
      key: randomUUID(),
    });
    const terminalResult = await callApi(
      officer.token,
      `/officer/applications/${terminal.id}/review`,
      { method: "POST", key: randomUUID() },
    );
    expect([draftResult.status, terminalResult.status]).toEqual([409, 409]);
    expect((await stateOf(draft.id))?.administrative_state).toBe("DRAFT");
    expect((await stateOf(terminal.id))?.administrative_state).toBe("APPROVED");
    record("OFFICER-17");
  });

  it("OFFICER-18 concurrent approval and rejection have one winner", async () => {
    const fixture = await createApplication({ state: "UNDER_REVIEW", payment: "SATISFIED" });
    await setCompleteReview(fixture);
    const results = await Promise.all([
      callApi(officer.token, `/officer/applications/${fixture.id}/approve`, {
        method: "POST",
        key: randomUUID(),
        body: {},
      }),
      callApi(officerTwo.token, `/officer/applications/${fixture.id}/reject`, {
        method: "POST",
        key: randomUUID(),
        body: { reason: "Resultado concurrente de prueba." },
      }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const state = await stateOf(fixture.id);
    expect(["APPROVED", "REJECTED"]).toContain(state?.administrative_state);
    const resolutions = await adminPool.query(
      "SELECT count(*)::int count FROM public.administrative_actions WHERE application_id=$1 AND action IN ('APPROVE','REJECT')",
      [fixture.id],
    );
    expect(resolutions.rows[0]?.count).toBe(1);
    record("OFFICER-18");
  });

  it("OFFICER-19 late Outbox uniqueness failure rolls back all transition effects", async () => {
    const fixture = await createApplication({ payment: "SATISFIED" });
    const dedupeKey = `${fixture.id}:APPLICATION_REVIEW_STARTED:v1`;
    await adminPool.query(
      "INSERT INTO public.outbox_events (application_id,event_type,dedupe_key,state) VALUES ($1,'APPLICATION_REVIEW_STARTED',$2,'PENDING')",
      [fixture.id, dedupeKey],
    );
    const before = await effectCounts(fixture.id);
    const result = await callApi(officer.token, `/officer/applications/${fixture.id}/review`, {
      method: "POST",
      key: randomUUID(),
    });
    const after = await effectCounts(fixture.id);
    expect(result.status).toBe(409);
    expect((await stateOf(fixture.id))?.administrative_state).toBe("SUBMITTED");
    expect(after).toEqual(before);
    record("OFFICER-19");
  });

  it("OFFICER-20 equivalent retry returns the original result without duplicates", async () => {
    const fixture = await createApplication({ payment: "SATISFIED" });
    const key = randomUUID();
    const path = `/officer/applications/${fixture.id}/review`;
    const first = await callApi(officer.token, path, { method: "POST", key });
    const count = await effectCounts(fixture.id);
    const second = await callApi(officer.token, path, { method: "POST", key });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(await effectCounts(fixture.id)).toEqual(count);
    record("OFFICER-20");
  });

  it("OFFICER-21 action, notification and Outbox persist together", async () => {
    const fixture = await createApplication({ payment: "SATISFIED" });
    const result = await callApi(officer.token, `/officer/applications/${fixture.id}/review`, {
      method: "POST",
      key: randomUUID(),
    });
    const effects = await effectCounts(fixture.id);
    expect(result.status).toBe(200);
    expect(effects).toEqual({ actions: "1", notifications: "1", outbox: "1" });
    expect((await stateOf(fixture.id))?.administrative_state).toBe("UNDER_REVIEW");
    record("OFFICER-21");
  });

  it("OFFICER-22 citizen sees resolution history for its own application", async () => {
    const fixture = await createApplication({ state: "UNDER_REVIEW", payment: "SATISFIED" });
    const reason = "Se requiere aportar un soporte ficticio legible.";
    const rejected = await callApi(officer.token, `/officer/applications/${fixture.id}/reject`, {
      method: "POST",
      key: randomUUID(),
      body: { reason },
    });
    expect(rejected.status).toBe(200);
    const result = await callApi(citizen.token, `/applications/${fixture.id}`);
    expect(result.status).toBe(200);
    expect(result.body.administrative_state).toBe("REJECTED");
    expect(result.body.resolved_at).toBeTruthy();
    expect(
      (result.body.actions as Array<{ action: string; reason: string }>).some(
        (action) => action.action === "REJECT" && action.reason === reason,
      ),
    ).toBe(true);
    record("OFFICER-22");
  });

  it("OFFICER-23 citizen cannot read another application's result or attachments", async () => {
    const fixture = await createApplication({
      state: "REJECTED",
      payment: "SATISFIED",
      applicant: citizenTwo,
    });
    const attachmentId = randomUUID();
    const key = `${citizenTwo.subject}/${fixture.id}/${attachmentId}.pdf`;
    await adminPool.query(
      "INSERT INTO public.attachments (id,application_id,storage_key,size_bytes,media_type,lifecycle_state,file_name,upload_state) VALUES ($1,$2,$3,40,'application/pdf','FROZEN','synthetic.pdf','VALIDATED')",
      [attachmentId, fixture.id, key],
    );
    const result = await callApi(citizen.token, `/applications/${fixture.id}`);
    const download = await callApi(
      citizen.token,
      `/applications/${fixture.id}/attachments/${attachmentId}/download`,
    );
    expect(result.status).toBe(404);
    expect(download.status).toBe(404);
    record("OFFICER-23");
  });

  it("OFFICER-24 direct authenticated persistence cannot bypass transitions", async () => {
    const fixture = await createApplication({ state: "UNDER_REVIEW", payment: "SATISFIED" });
    const identity = await verifiedIdentity(citizen.token);
    let stateError: unknown;
    try {
      await uow.runAsUser(identity, (transaction) =>
        transaction.query(
          "UPDATE public.applications SET administrative_state='APPROVED' WHERE id=$1",
          [fixture.id],
        ),
      );
    } catch (error) {
      stateError = error;
    }
    let actionError: unknown;
    try {
      await uow.runAsUser(identity, (transaction) =>
        transaction.query(
          `INSERT INTO public.administrative_actions (application_id,actor_identity_id,action,to_state,occurred_at)
         VALUES ($1,$2,'APPROVE','APPROVED',now())`,
          [fixture.id, citizen.identityId],
        ),
      );
    } catch (error) {
      actionError = error;
    }
    expect((stateError as { code?: string } | undefined)?.code).toBe("42501");
    expect((actionError as { code?: string } | undefined)?.code).toBe("42501");
    expect((await stateOf(fixture.id))?.administrative_state).toBe("UNDER_REVIEW");
    expect(await actionCount(fixture.id, "APPROVE")).toBe(0);
    record("OFFICER-24");
  });
});

async function verifiedIdentity(token: string): Promise<VerifiedIdentity> {
  return verifySupabaseAccessToken(token, {
    jwksUrl: `${apiUrl.replace(/\/$/, "")}/auth/v1/.well-known/jwks.json`,
    issuer: `${apiUrl.replace(/\/$/, "")}/auth/v1`,
    authUrl: apiUrl,
    anonKey,
    allowSymmetricLookup: true,
  });
}
