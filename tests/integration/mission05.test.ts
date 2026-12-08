import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPostgresPool } from "@/server/db/pool";
import { PostgresUnitOfWork } from "@/server/db/unit-of-work";
import {
  processSignedPaymentWebhook,
  signPaymentWebhook,
  type PaymentWebhookEvent,
} from "@/server/integrations/payment-webhook";
import worker from "@/worker/index";
import {
  createMission05Actor,
  createMission05Application,
  type Mission05Actor,
  type Mission05Application,
} from "./helpers/mission05";

type ApiResult = { status: number; body: Record<string, unknown> };
type ScenarioResult = { id: string; outcome: "PASS" };

const scenarios: ScenarioResult[] = [];
const webhookSecretVariable = "PAYMENT_WEBHOOK_SECRET";
let adminPool: ReturnType<typeof createPostgresPool>;
let appPool: ReturnType<typeof createPostgresPool>;
let uow: PostgresUnitOfWork;
let apiUrl = "";
let anonKey = "";
let webhookSecret = "";
let citizen: Mission05Actor;
let citizenTwo: Mission05Actor;
let officer: Mission05Actor;
let workerEnv: {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  HYPERDRIVE: { connectionString: string };
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_ALLOW_HS256_LOOKUP: string;
  PAYMENT_WEBHOOK_SECRET: string;
};

function assertMemoryHeadroom() {
  const output = execFileSync("memory_pressure", [], { encoding: "utf8" });
  const match = output.match(/System-wide memory free percentage:\s*(\d+)%/);
  if (!match || Number(match[1]) < 25) {
    throw new Error("MISSION_05 integration stopped by the 25% host memory guard.");
  }
}

function record(...ids: string[]) {
  for (const id of ids) scenarios.push({ id, outcome: "PASS" });
}

function newEvent(
  application: Mission05Application,
  overrides: Partial<PaymentWebhookEvent> = {},
): PaymentWebhookEvent {
  return {
    event_id: `m05-event-${randomUUID()}`,
    transaction_id: `m05-transaction-${randomUUID()}`,
    reference: application.paymentReference,
    amount_cop: 50000,
    currency: "COP",
    status: "SUCCEEDED",
    occurred_at: new Date().toISOString(),
    ...overrides,
  };
}

async function callApi(
  token: string,
  path: string,
  options: { method?: string; body?: unknown; key?: string } = {},
): Promise<ApiResult> {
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
    body: (await response.json().catch(() => ({}))) as Record<string, unknown>,
  };
}

async function callWebhook(
  event: PaymentWebhookEvent,
  options: {
    provider?: string;
    rawBody?: Uint8Array;
    signature?: string;
    timestamp?: string;
  } = {},
): Promise<ApiResult> {
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000).toString();
  const rawBody = options.rawBody ?? new TextEncoder().encode(JSON.stringify(event));
  const signature =
    options.signature ?? (await signPaymentWebhook(rawBody, timestamp, webhookSecret));
  const requestBody = new ArrayBuffer(rawBody.byteLength);
  new Uint8Array(requestBody).set(rawBody);
  const response = await worker.fetch(
    new Request(`http://localhost/api/v1/webhooks/payments/${options.provider ?? "sandbox"}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Provider-Timestamp": timestamp,
        "X-Provider-Signature": signature,
      },
      body: requestBody,
    }),
    workerEnv,
  );
  return {
    status: response.status,
    body: (await response.json().catch(() => ({}))) as Record<string, unknown>,
  };
}

async function facts(applicationId: string) {
  const result = await adminPool.query<{
    satisfaction_state: string;
    obligation_state: string;
    reconciliation_state: string;
    transaction_count: string;
    applied_count: string;
    applied_amount: string;
    event_count: string;
    delivery_count: string;
    discrepancy_count: string;
    payment_notifications: string;
    payment_outbox: string;
    treasury_receipts: string;
    reconciliation_rows: string;
    treasury_state: string | null;
  }>(
    `SELECT obligation.satisfaction_state, application.obligation_state,
       application.reconciliation_state,
       (SELECT count(*)::text FROM public.payment_transactions transaction
        WHERE transaction.obligation_id = obligation.id) AS transaction_count,
       (SELECT count(*)::text FROM public.payment_transactions transaction
        WHERE transaction.obligation_id = obligation.id AND transaction.applied_to_obligation) AS applied_count,
       (SELECT coalesce(sum(transaction.amount_cop), 0)::text
        FROM public.payment_transactions transaction
        WHERE transaction.obligation_id = obligation.id AND transaction.applied_to_obligation) AS applied_amount,
       (SELECT count(*)::text FROM public.provider_events provider_event
        JOIN public.payment_transactions transaction ON transaction.id = provider_event.payment_transaction_id
        WHERE transaction.obligation_id = obligation.id) AS event_count,
       (SELECT count(*)::text FROM public.webhook_deliveries delivery
        JOIN public.provider_events provider_event ON provider_event.id = delivery.provider_event_id
        JOIN public.payment_transactions transaction ON transaction.id = provider_event.payment_transaction_id
        WHERE transaction.obligation_id = obligation.id) AS delivery_count,
       (SELECT count(*)::text FROM public.financial_discrepancies discrepancy
        WHERE discrepancy.obligation_id = obligation.id) AS discrepancy_count,
       (SELECT count(*)::text FROM public.notifications notification
        WHERE notification.application_id = application.id
          AND notification.notification_type = 'PAYMENT_CONFIRMED') AS payment_notifications,
       (SELECT count(*)::text FROM public.outbox_events event
        WHERE event.application_id = application.id AND event.event_type = 'PAYMENT_APPLIED') AS payment_outbox,
       (SELECT count(*)::text FROM integration_sim.treasury_receipts receipt
        WHERE receipt.obligation_id = obligation.id) AS treasury_receipts,
       (SELECT count(*)::text FROM public.treasury_reconciliations treasury
        WHERE treasury.obligation_id = obligation.id) AS reconciliation_rows,
       (SELECT state FROM public.treasury_reconciliations treasury
        WHERE treasury.obligation_id = obligation.id ORDER BY created_at DESC LIMIT 1) AS treasury_state
     FROM public.payment_obligations obligation
     JOIN public.applications application ON application.id = obligation.application_id
     WHERE application.id = $1`,
    [applicationId],
  );
  const row = result.rows[0];
  if (!row) throw new Error("application_fixture_missing");
  return {
    ...row,
    transaction_count: Number(row.transaction_count),
    applied_count: Number(row.applied_count),
    applied_amount: Number(row.applied_amount),
    event_count: Number(row.event_count),
    delivery_count: Number(row.delivery_count),
    discrepancy_count: Number(row.discrepancy_count),
    payment_notifications: Number(row.payment_notifications),
    payment_outbox: Number(row.payment_outbox),
    treasury_receipts: Number(row.treasury_receipts),
    reconciliation_rows: Number(row.reconciliation_rows),
  };
}

async function runDispatcher(
  applicationId: string,
  args: string[] = [],
): Promise<{
  claimed: string[];
  delivered: string[];
  retryable: { id: string; code: string }[];
  crashed: string[];
}> {
  const output = execFileSync(
    "node",
    ["scripts/dispatch-outbox.mjs", "--application-id", applicationId, "--limit", "20", ...args],
    { encoding: "utf8", timeout: 30_000 },
  );
  return JSON.parse(output) as {
    claimed: string[];
    delivered: string[];
    retryable: { id: string; code: string }[];
    crashed: string[];
  };
}

async function setOutboxDue(applicationId: string, eventType: string) {
  await adminPool.query(
    `UPDATE public.outbox_events SET state = 'RETRYABLE', next_attempt_at = clock_timestamp() - interval '1 second',
       locked_by = NULL, lock_token = NULL, lease_expires_at = NULL
     WHERE application_id = $1 AND event_type = $2`,
    [applicationId, eventType],
  );
}

beforeAll(async () => {
  assertMemoryHeadroom();
  process.loadEnvFile("supabase/.env.local");
  process.loadEnvFile("supabase/.temp/.env.local.stack");
  apiUrl = process.env.SUPABASE_URL ?? "";
  anonKey = process.env.SUPABASE_ANON_KEY ?? "";
  webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET ?? "";
  const databaseUrl = process.env.DB_URL ?? "";
  const appDatabaseUrl = process.env.APP_DATABASE_URL ?? "";
  if (!apiUrl || !anonKey || !webhookSecret || !databaseUrl || !appDatabaseUrl) {
    throw new Error("MISSION_05 requires the prepared local B stack and local HMAC secret.");
  }
  for (const value of [databaseUrl, appDatabaseUrl]) {
    const target = new URL(value);
    if (target.hostname !== "127.0.0.1" || target.port !== "23512") {
      throw new Error("MISSION_05 refuses a database outside local B at 127.0.0.1:23512.");
    }
  }
  adminPool = createPostgresPool(databaseUrl, 3);
  appPool = createPostgresPool(appDatabaseUrl, 4);
  uow = new PostgresUnitOfWork(appPool);
  workerEnv = {
    ASSETS: { fetch: async () => new Response("not_used", { status: 404 }) },
    HYPERDRIVE: { connectionString: appDatabaseUrl },
    SUPABASE_URL: apiUrl,
    SUPABASE_ANON_KEY: anonKey,
    SUPABASE_ALLOW_HS256_LOOKUP: "true",
    [webhookSecretVariable]: webhookSecret,
  };
  citizen = await createMission05Actor(adminPool, apiUrl, anonKey, "CITIZEN", "citizen");
  citizenTwo = await createMission05Actor(adminPool, apiUrl, anonKey, "CITIZEN", "citizen-two");
  officer = await createMission05Actor(adminPool, apiUrl, anonKey, "OFFICER", "officer");
});

beforeEach(assertMemoryHeadroom);

afterAll(async () => {
  if (appPool) await appPool.end();
  if (adminPool) await adminPool.end();
  if (scenarios.length) {
    mkdirSync("evidence/integrations/2026-12-08", { recursive: true });
    writeFileSync(
      "evidence/integrations/2026-12-08/payment-tests.json",
      `${JSON.stringify(
        {
          mission: "MISSION_05_INTEGRATIONS",
          suite: "PAY-01..22",
          observed_at_utc: new Date().toISOString(),
          target: "local Supabase/PostgreSQL B at 127.0.0.1:23512",
          fixture_data: "synthetic; retained; credentials and HMAC secret omitted",
          scenarios,
        },
        null,
        2,
      )}\n`,
      { mode: 0o644 },
    );
  }
});

describe("MISSION_05 payment gateway and webhook against PostgreSQL", () => {
  it("PAY-01 reads persisted receipt; PAY-02 blocks cross-citizen access", async () => {
    const application = await createMission05Application(adminPool, citizen);
    const own = await callApi(citizen.token, `/applications/${application.id}/payment-obligation`);
    expect(own.status).toBe(200);
    expect(own.body).toMatchObject({
      local_folio: application.folio,
      payment_reference: application.paymentReference,
      amount_cop: 50000,
      currency: "COP",
      financial_state: "OPEN",
    });
    const foreign = await callApi(
      citizenTwo.token,
      `/applications/${application.id}/payment-obligation`,
    );
    expect(foreign.status).toBe(404);
    const foreignPayment = await callApi(
      citizenTwo.token,
      `/applications/${application.id}/payments/simulate`,
      { method: "POST" },
    );
    expect(foreignPayment.status).toBe(404);
    record("PAY-01", "PAY-02");
  });

  it("PAY-03 creates a sandbox confirmation from backend persistence", async () => {
    const application = await createMission05Application(adminPool, citizen);
    const response = await callApi(
      citizen.token,
      `/applications/${application.id}/payments/simulate`,
      { method: "POST" },
    );
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      simulated: true,
      outcome: "accepted",
      payment_reference: application.paymentReference,
      amount_cop: 50000,
      currency: "COP",
      financial_state: "SATISFIED",
    });
    const persisted = await facts(application.id);
    expect(persisted.applied_amount).toBe(50000);
    record("PAY-03");
  });

  it("PAY-04 accepts valid HMAC; PAY-05 rejects bad signature; PAY-06 rejects body alteration", async () => {
    const validApplication = await createMission05Application(adminPool, citizen);
    const valid = await callWebhook(newEvent(validApplication));
    expect(valid.status).toBe(200);
    expect(valid.body.outcome).toBe("accepted");

    const invalidApplication = await createMission05Application(adminPool, citizen);
    const invalidEvent = newEvent(invalidApplication);
    const invalid = await callWebhook(invalidEvent, { signature: `v1=${"0".repeat(64)}` });
    expect(invalid.status).toBe(401);
    expect((await facts(invalidApplication.id)).transaction_count).toBe(0);

    const changedApplication = await createMission05Application(adminPool, citizen);
    const changedEvent = newEvent(changedApplication);
    const signedBody = new TextEncoder().encode(JSON.stringify(changedEvent));
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await signPaymentWebhook(signedBody, timestamp, webhookSecret);
    const tamperedBody = new TextEncoder().encode(
      JSON.stringify({ ...changedEvent, amount_cop: 49999 }),
    );
    const changed = await callWebhook(changedEvent, {
      rawBody: tamperedBody,
      timestamp,
      signature,
    });
    expect(changed.status).toBe(401);
    expect((await facts(changedApplication.id)).transaction_count).toBe(0);
    record("PAY-04", "PAY-05", "PAY-06");
  });

  it("PAY-07 records repeat deliveries once; PAY-08 serializes ten concurrent copies", async () => {
    const repeated = await createMission05Application(adminPool, citizen);
    const repeatedEvent = newEvent(repeated);
    expect((await callWebhook(repeatedEvent)).body.outcome).toBe("accepted");
    expect((await callWebhook(repeatedEvent)).body.outcome).toBe("duplicate");
    const repeatFacts = await facts(repeated.id);
    expect(repeatFacts).toMatchObject({
      transaction_count: 1,
      applied_count: 1,
      applied_amount: 50000,
      event_count: 1,
      delivery_count: 2,
      payment_notifications: 1,
      payment_outbox: 1,
    });

    const concurrent = await createMission05Application(adminPool, citizen);
    const concurrentEvent = newEvent(concurrent);
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => callWebhook(concurrentEvent)),
    );
    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect(responses.filter((response) => response.body.outcome === "accepted")).toHaveLength(1);
    expect(responses.filter((response) => response.body.outcome === "duplicate")).toHaveLength(9);
    const concurrentFacts = await facts(concurrent.id);
    expect(concurrentFacts).toMatchObject({
      transaction_count: 1,
      applied_count: 1,
      applied_amount: 50000,
      event_count: 1,
      delivery_count: 10,
      payment_notifications: 1,
      payment_outbox: 1,
    });
    record("PAY-07", "PAY-08");
  });

  it("PAY-09 preserves distinct event IDs for one transaction; PAY-10 records incompatible data", async () => {
    const application = await createMission05Application(adminPool, citizen);
    const first = newEvent(application);
    expect((await callWebhook(first)).body.outcome).toBe("accepted");
    const secondEvent = { ...first, event_id: `m05-second-event-${randomUUID()}` };
    expect((await callWebhook(secondEvent)).body.outcome).toBe("accepted");
    let persisted = await facts(application.id);
    expect(persisted).toMatchObject({ transaction_count: 1, applied_count: 1, event_count: 2 });

    const conflict = {
      ...secondEvent,
      event_id: `m05-conflict-event-${randomUUID()}`,
      amount_cop: 49000,
    };
    const conflictResult = await callWebhook(conflict);
    expect(conflictResult.body.outcome).toBe("financial_exception");
    persisted = await facts(application.id);
    expect(persisted).toMatchObject({
      transaction_count: 1,
      applied_count: 1,
      applied_amount: 50000,
    });
    expect(persisted.discrepancy_count).toBe(1);
    const evidence = await adminPool.query(
      `SELECT evidence FROM public.financial_discrepancies discrepancy
       JOIN public.payment_transactions transaction ON transaction.id = discrepancy.payment_transaction_id
       WHERE transaction.obligation_id = $1`,
      [application.obligationId],
    );
    expect(evidence.rows[0]?.evidence).toMatchObject({ attempted_payload: conflict });
    record("PAY-09", "PAY-10");
  });

  it("PAY-11 quarantines unknown references; PAY-12/13 preserve partial and excess payments; PAY-14 rejects currency mismatch", async () => {
    const unmatched = await createMission05Application(adminPool, citizen);
    const unknown = newEvent(unmatched, { reference: `UNKNOWN-${randomUUID()}` });
    expect((await callWebhook(unknown)).body.outcome).toBe("financial_exception");
    expect((await facts(unmatched.id)).transaction_count).toBe(0);
    const unmatchedRow = await adminPool.query(
      `SELECT kind FROM public.financial_discrepancies WHERE payment_transaction_id = (
         SELECT id FROM public.payment_transactions WHERE provider = 'sandbox' AND external_transaction_id = $1
       )`,
      [unknown.transaction_id],
    );
    expect(unmatchedRow.rows[0]?.kind).toBe("UNMATCHED");

    for (const [amount, expected] of [
      [25000, "PARTIAL"],
      [75000, "OVERPAYMENT"],
    ] as const) {
      const application = await createMission05Application(adminPool, citizen);
      const event = newEvent(application, { amount_cop: amount });
      expect((await callWebhook(event)).body.outcome).toBe("financial_exception");
      const persisted = await facts(application.id);
      expect(persisted).toMatchObject({
        satisfaction_state: "EXCEPTION",
        obligation_state: "EXCEPTION",
        applied_count: 0,
        applied_amount: 0,
        discrepancy_count: 1,
      });
      const item = await adminPool.query(
        `SELECT classification FROM public.payment_transactions
         WHERE provider = 'sandbox' AND external_transaction_id = $1`,
        [event.transaction_id],
      );
      expect(item.rows[0]?.classification).toBe(expected);
    }

    const currencyApplication = await createMission05Application(adminPool, citizen);
    const currencyEvent = newEvent(currencyApplication, { currency: "USD" });
    expect((await callWebhook(currencyEvent)).body.outcome).toBe("financial_exception");
    const currencyFacts = await facts(currencyApplication.id);
    expect(currencyFacts).toMatchObject({ satisfaction_state: "EXCEPTION", applied_count: 0 });
    const currencyDiscrepancy = await adminPool.query(
      `SELECT kind FROM public.financial_discrepancies WHERE payment_transaction_id = (
         SELECT id FROM public.payment_transactions WHERE provider = 'sandbox' AND external_transaction_id = $1
       )`,
      [currencyEvent.transaction_id],
    );
    expect(currencyDiscrepancy.rows[0]?.kind).toBe("CURRENCY_MISMATCH");
    record("PAY-11", "PAY-12", "PAY-13", "PAY-14");
  });

  it("PAY-15 records a second external transaction without reapplying the obligation", async () => {
    const application = await createMission05Application(adminPool, citizen);
    expect((await callWebhook(newEvent(application))).body.outcome).toBe("accepted");
    const second = newEvent(application);
    expect((await callWebhook(second)).body.outcome).toBe("financial_exception");
    const persisted = await facts(application.id);
    expect(persisted).toMatchObject({
      satisfaction_state: "SATISFIED",
      transaction_count: 2,
      applied_count: 1,
      applied_amount: 50000,
      discrepancy_count: 1,
      reconciliation_state: "EXCEPTION",
    });
    const discrepancy = await adminPool.query(
      `SELECT kind FROM public.financial_discrepancies WHERE obligation_id = $1`,
      [application.obligationId],
    );
    expect(discrepancy.rows[0]?.kind).toBe("SECOND_TRANSACTION");
    record("PAY-15");
  });

  it("PAY-16 serializes two different transactions against one obligation", async () => {
    const application = await createMission05Application(adminPool, citizen);
    const responses = await Promise.all([
      callWebhook(newEvent(application)),
      callWebhook(newEvent(application)),
    ]);
    expect(responses.filter((response) => response.body.outcome === "accepted")).toHaveLength(1);
    expect(
      responses.filter((response) => response.body.outcome === "financial_exception"),
    ).toHaveLength(1);
    const persisted = await facts(application.id);
    expect(persisted).toMatchObject({
      transaction_count: 2,
      applied_count: 1,
      applied_amount: 50000,
      payment_notifications: 1,
      payment_outbox: 1,
    });
    record("PAY-16");
  });

  it("PAY-17 rolls back all financial writes; PAY-18 safely retries", async () => {
    const application = await createMission05Application(adminPool, citizen);
    const event = newEvent(application);
    const rawBody = new TextEncoder().encode(JSON.stringify(event));
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = await signPaymentWebhook(rawBody, timestamp, webhookSecret);
    await expect(
      processSignedPaymentWebhook({
        provider: "sandbox",
        rawBody,
        signature,
        signedTimestamp: timestamp,
        secret: webhookSecret,
        uow,
        faultHook: () => {
          throw new Error("injected_failure_after_financial_writes");
        },
      }),
    ).rejects.toThrow("injected_failure_after_financial_writes");
    expect(await facts(application.id)).toMatchObject({
      satisfaction_state: "OPEN",
      transaction_count: 0,
      event_count: 0,
      delivery_count: 0,
      payment_notifications: 0,
      payment_outbox: 0,
    });
    expect((await callWebhook(event)).body.outcome).toBe("accepted");
    expect(await facts(application.id)).toMatchObject({
      satisfaction_state: "SATISFIED",
      transaction_count: 1,
      applied_count: 1,
      payment_notifications: 1,
      payment_outbox: 1,
    });
    record("PAY-17", "PAY-18");
  });

  it("PAY-19 commits event, transaction, obligation, action, reconciliation, notification and Outbox together", async () => {
    const application = await createMission05Application(adminPool, citizen);
    const result = await callWebhook(newEvent(application));
    expect(result.body.outcome).toBe("accepted");
    const persisted = await facts(application.id);
    expect(persisted).toMatchObject({
      satisfaction_state: "SATISFIED",
      obligation_state: "SATISFIED",
      reconciliation_state: "PENDING",
      transaction_count: 1,
      applied_count: 1,
      applied_amount: 50000,
      event_count: 1,
      delivery_count: 1,
      payment_notifications: 1,
      payment_outbox: 1,
      reconciliation_rows: 1,
      treasury_state: "PENDING",
    });
    const action = await adminPool.query(
      `SELECT identity.identity_kind, action.action FROM public.administrative_actions action
       JOIN public.auth_identities identity ON identity.id = action.actor_identity_id
       WHERE action.application_id = $1 AND action.action = 'PAYMENT_APPLIED'`,
      [application.id],
    );
    expect(action.rows).toEqual([{ identity_kind: "INTEGRATION", action: "PAYMENT_APPLIED" }]);
    record("PAY-19");
  });

  it("PAY-20 blocks review without payment and PAY-21 allows the existing review command after payment", async () => {
    const blocked = await createMission05Application(adminPool, citizen);
    const denied = await callApi(officer.token, `/officer/applications/${blocked.id}/review`, {
      method: "POST",
      key: randomUUID(),
    });
    expect(denied.status).toBe(422);
    expect(await facts(blocked.id)).toMatchObject({
      satisfaction_state: "OPEN",
      obligation_state: "OPEN",
    });

    const paid = await createMission05Application(adminPool, citizen);
    expect(
      (
        await callApi(citizen.token, `/applications/${paid.id}/payments/simulate`, {
          method: "POST",
        })
      ).status,
    ).toBe(200);
    const started = await callApi(officer.token, `/officer/applications/${paid.id}/review`, {
      method: "POST",
      key: randomUUID(),
    });
    expect(started.status).toBe(200);
    expect((started.body.item as Record<string, unknown>).administrative_state).toBe(
      "UNDER_REVIEW",
    );
    record("PAY-20", "PAY-21");
  });

  it("PAY-22 keeps a valid applied payment when simulated Treasury is unavailable", async () => {
    const application = await createMission05Application(adminPool, citizen);
    expect((await callWebhook(newEvent(application))).body.outcome).toBe("accepted");
    await runDispatcher(application.id, ["--fail-adapter", "treasury"]);
    const persisted = await facts(application.id);
    expect(persisted).toMatchObject({
      satisfaction_state: "SATISFIED",
      applied_count: 1,
      applied_amount: 50000,
      treasury_receipts: 0,
      treasury_state: "PENDING",
      reconciliation_state: "PENDING",
    });
    record("PAY-22");
  });
});

describe("MISSION_05 Outbox and local simulated adapters against PostgreSQL", () => {
  it("INT-01 creates a synthetic municipal case with snapshots and attachment metadata", async () => {
    const application = await createMission05Application(adminPool, citizen);
    const result = await runDispatcher(application.id);
    expect(result.delivered).toHaveLength(1);
    expect(result.delivered[0]).toMatch(/^[0-9a-f-]{36}$/i);
    const municipal = await adminPool.query(
      `SELECT id, local_folio, current_state, current_version,
         applicant_snapshot, property_snapshot, attachment_metadata
       FROM integration_sim.municipal_cases WHERE application_id = $1`,
      [application.id],
    );
    expect(municipal.rows[0]).toMatchObject({
      id: `MUNI-${application.folio}`,
      local_folio: application.folio,
      current_state: "SUBMITTED",
      current_version: 1,
    });
    expect(municipal.rows[0]?.applicant_snapshot.document_type).toBe("OTHER");
    expect(municipal.rows[0]?.property_snapshot.address).toContain(application.folio);
    expect(municipal.rows[0]?.attachment_metadata).toHaveLength(1);
    record("INT-01");
  });

  it("INT-02 idempotently replays municipal delivery without duplicating case or action", async () => {
    const application = await createMission05Application(adminPool, citizen);
    await runDispatcher(application.id);
    await setOutboxDue(application.id, "APPLICATION_SUBMITTED");
    await runDispatcher(application.id);
    const rows = await adminPool.query(
      `SELECT
         (SELECT count(*) FROM integration_sim.municipal_cases WHERE application_id = $1)::int AS cases,
         (SELECT count(*) FROM integration_sim.municipal_case_actions WHERE application_id = $1)::int AS actions,
         (SELECT count(*) FROM public.integration_deliveries delivery
          JOIN public.outbox_events event ON event.id = delivery.outbox_event_id
          WHERE event.application_id = $1 AND event.event_type = 'APPLICATION_SUBMITTED')::int AS attempts`,
      [application.id],
    );
    expect(rows.rows[0]).toEqual({ cases: 1, actions: 1, attempts: 2 });
    record("INT-02");
  });

  it("INT-03 syncs review and resolution actions in sequence", async () => {
    const application = await createMission05Application(adminPool, citizen);
    const connection = await adminPool.connect();
    try {
      await connection.query(
        `INSERT INTO public.outbox_events (application_id,event_type,dedupe_key,state)
         VALUES ($1,'APPLICATION_REVIEW_STARTED',$2,'PENDING'),
                ($1,'APPLICATION_APPROVED',$3,'PENDING')`,
        [application.id, `${application.id}:M05-review`, `${application.id}:M05-approved`],
      );
    } finally {
      connection.release();
    }
    await runDispatcher(application.id);
    const rows = await adminPool.query(
      `SELECT current_state, current_version FROM integration_sim.municipal_cases
       WHERE application_id = $1`,
      [application.id],
    );
    const actions = await adminPool.query(
      `SELECT action, state_version FROM integration_sim.municipal_case_actions
       WHERE application_id = $1 ORDER BY state_version`,
      [application.id],
    );
    expect(rows.rows[0]).toEqual({ current_state: "APPROVED", current_version: 3 });
    expect(actions.rows.map((row) => row.action)).toEqual([
      "APPLICATION_SUBMITTED",
      "APPLICATION_REVIEW_STARTED",
      "APPLICATION_APPROVED",
    ]);
    record("INT-03");
  });

  it("INT-04 preserves local filing on municipal outage; INT-05 recovers by retry", async () => {
    const application = await createMission05Application(adminPool, citizen);
    await runDispatcher(application.id, ["--fail-adapter", "municipal"]);
    let state = await adminPool.query(
      `SELECT event.state AS outbox_state, app.administrative_state,
         reference.sync_state, reference.external_case_id
       FROM public.outbox_events event
       JOIN public.applications app ON app.id = event.application_id
       JOIN public.municipal_case_references reference ON reference.application_id = app.id
       WHERE event.application_id = $1 AND event.event_type = 'APPLICATION_SUBMITTED'`,
      [application.id],
    );
    expect(state.rows[0]).toMatchObject({
      outbox_state: "RETRYABLE",
      administrative_state: "SUBMITTED",
      sync_state: "PENDING",
      external_case_id: null,
    });
    await setOutboxDue(application.id, "APPLICATION_SUBMITTED");
    await runDispatcher(application.id);
    state = await adminPool.query(
      `SELECT event.state AS outbox_state, reference.sync_state, reference.external_case_id
       FROM public.outbox_events event
       JOIN public.municipal_case_references reference ON reference.application_id = event.application_id
       WHERE event.application_id = $1 AND event.event_type = 'APPLICATION_SUBMITTED'`,
      [application.id],
    );
    expect(state.rows[0]).toMatchObject({
      outbox_state: "DELIVERED",
      sync_state: "SYNCED",
      external_case_id: `MUNI-${application.folio}`,
    });
    record("INT-04", "INT-05");
  });

  it("INT-06 refuses state regression when older municipal action arrives late", async () => {
    const application = await createMission05Application(adminPool, citizen);
    await adminPool.query(
      `INSERT INTO public.outbox_events (application_id,event_type,dedupe_key,state,created_at)
       VALUES ($1,'APPLICATION_REVIEW_STARTED',$2,'PENDING',clock_timestamp() - interval '3 seconds'),
              ($1,'APPLICATION_APPROVED',$3,'PENDING',clock_timestamp() - interval '2 seconds')`,
      [application.id, `${application.id}:M05-late-review`, `${application.id}:M05-late-approve`],
    );
    await adminPool.query(
      `UPDATE public.outbox_events SET created_at = clock_timestamp() + interval '3 seconds'
       WHERE application_id = $1 AND event_type = 'APPLICATION_SUBMITTED'`,
      [application.id],
    );
    await runDispatcher(application.id);
    const result = await adminPool.query(
      `SELECT current_state, current_version FROM integration_sim.municipal_cases
       WHERE application_id = $1`,
      [application.id],
    );
    const lateSubmission = await adminPool.query(
      `SELECT applied_to_current_state FROM integration_sim.municipal_case_actions
       WHERE application_id = $1 AND action = 'APPLICATION_SUBMITTED'`,
      [application.id],
    );
    expect(result.rows[0]).toEqual({ current_state: "APPROVED", current_version: 3 });
    expect(lateSubmission.rows[0]?.applied_to_current_state).toBe(false);
    record("INT-06");
  });

  it("INT-07 registers one Treasury receipt; INT-08 redelivery keeps one receipt", async () => {
    const application = await createMission05Application(adminPool, citizen);
    expect((await callWebhook(newEvent(application))).body.outcome).toBe("accepted");
    await runDispatcher(application.id);
    await setOutboxDue(application.id, "PAYMENT_APPLIED");
    await runDispatcher(application.id);
    const persisted = await facts(application.id);
    expect(persisted).toMatchObject({
      treasury_receipts: 1,
      treasury_state: "RECONCILED",
      reconciliation_state: "RECONCILED",
    });
    const deliveryCount = await adminPool.query(
      `SELECT count(*)::int AS count FROM public.integration_deliveries delivery
       JOIN public.outbox_events event ON event.id = delivery.outbox_event_id
       WHERE event.application_id = $1 AND event.event_type = 'PAYMENT_APPLIED'`,
      [application.id],
    );
    expect(deliveryCount.rows[0]?.count).toBe(2);
    record("INT-07", "INT-08");
  });

  it("INT-09 retries a temporary Treasury outage after backoff becomes due", async () => {
    const application = await createMission05Application(adminPool, citizen);
    expect((await callWebhook(newEvent(application))).body.outcome).toBe("accepted");
    await runDispatcher(application.id, ["--fail-adapter", "treasury"]);
    await setOutboxDue(application.id, "PAYMENT_APPLIED");
    await runDispatcher(application.id);
    expect(await facts(application.id)).toMatchObject({
      satisfaction_state: "SATISFIED",
      treasury_receipts: 1,
      treasury_state: "RECONCILED",
      reconciliation_state: "RECONCILED",
    });
    record("INT-09");
  });

  it("INT-10 concurrent claimers get disjoint leases", async () => {
    const application = await createMission05Application(adminPool, citizen);
    await adminPool.query(
      `INSERT INTO public.outbox_events (application_id,event_type,dedupe_key,state)
       VALUES ($1,'APPLICATION_REVIEW_STARTED',$2,'PENDING')`,
      [application.id, `${application.id}:M05-concurrent-claim`],
    );
    const invoke = () =>
      JSON.parse(
        execFileSync(
          "node",
          [
            "scripts/dispatch-outbox.mjs",
            "--application-id",
            application.id,
            "--limit",
            "1",
            "--claim-only",
          ],
          { encoding: "utf8", timeout: 30_000 },
        ),
      ) as { claimed: string[] };
    const [first, second] = await Promise.all([
      Promise.resolve().then(invoke),
      Promise.resolve().then(invoke),
    ]);
    expect(first.claimed).toHaveLength(1);
    expect(second.claimed).toHaveLength(1);
    expect(first.claimed[0]).not.toBe(second.claimed[0]);
    await adminPool.query(
      `UPDATE public.outbox_events SET lease_expires_at = clock_timestamp() - interval '1 second'
       WHERE application_id = $1`,
      [application.id],
    );
    await runDispatcher(application.id);
    record("INT-10");
  });

  it("INT-11 deduplicates after an external effect and failed local acknowledgement", async () => {
    const application = await createMission05Application(adminPool, citizen);
    await runDispatcher(application.id, ["--crash-after-effect"]);
    const before = await adminPool.query(
      `SELECT event.state AS outbox_state,
         (SELECT count(*) FROM integration_sim.municipal_cases WHERE application_id = $1)::int AS cases,
         (SELECT count(*) FROM integration_sim.municipal_case_actions WHERE application_id = $1)::int AS actions,
         (SELECT count(*) FROM public.integration_deliveries delivery
          JOIN public.outbox_events outbox ON outbox.id = delivery.outbox_event_id
          WHERE outbox.application_id = $1 AND outbox.event_type = 'APPLICATION_SUBMITTED')::int AS attempts
       FROM public.outbox_events event WHERE event.application_id = $1
         AND event.event_type = 'APPLICATION_SUBMITTED'`,
      [application.id],
    );
    expect(before.rows[0]).toEqual({
      outbox_state: "PROCESSING",
      cases: 1,
      actions: 1,
      attempts: 0,
    });
    await adminPool.query(
      `UPDATE public.outbox_events SET lease_expires_at = clock_timestamp() - interval '1 second'
       WHERE application_id = $1 AND event_type = 'APPLICATION_SUBMITTED'`,
      [application.id],
    );
    await runDispatcher(application.id);
    const after = await adminPool.query(
      `SELECT event.state AS outbox_state,
         (SELECT count(*) FROM integration_sim.municipal_cases WHERE application_id = $1)::int AS cases,
         (SELECT count(*) FROM integration_sim.municipal_case_actions WHERE application_id = $1)::int AS actions
       FROM public.outbox_events event WHERE event.application_id = $1
         AND event.event_type = 'APPLICATION_SUBMITTED'`,
      [application.id],
    );
    expect(after.rows[0]).toEqual({ outbox_state: "DELIVERED", cases: 1, actions: 1 });
    record("INT-11");
  });

  it("INT-12 recovers a claimed event after lease expiry", async () => {
    const application = await createMission05Application(adminPool, citizen);
    const claim = JSON.parse(
      execFileSync(
        "node",
        [
          "scripts/dispatch-outbox.mjs",
          "--application-id",
          application.id,
          "--limit",
          "1",
          "--claim-only",
          "--lease-seconds",
          "0",
        ],
        { encoding: "utf8", timeout: 30_000 },
      ),
    ) as { claimed: string[] };
    expect(claim.claimed).toHaveLength(1);
    await runDispatcher(application.id);
    const result = await adminPool.query(
      `SELECT state, attempt_count FROM public.outbox_events
       WHERE application_id = $1 AND event_type = 'APPLICATION_SUBMITTED'`,
      [application.id],
    );
    expect(result.rows[0]).toEqual({ state: "DELIVERED", attempt_count: 2 });
    record("INT-12");
  });

  it("INT-13 caps retries and leaves an auditable dead letter", async () => {
    const application = await createMission05Application(adminPool, citizen);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await runDispatcher(application.id, ["--fail-adapter", "municipal"]);
      if (attempt < 5) await setOutboxDue(application.id, "APPLICATION_SUBMITTED");
    }
    const result = await adminPool.query(
      `SELECT state, attempt_count, last_error_code,
         (SELECT count(*)::int FROM public.integration_deliveries delivery
          WHERE delivery.outbox_event_id = event.id) AS delivery_attempts
       FROM public.outbox_events event
       WHERE application_id = $1 AND event_type = 'APPLICATION_SUBMITTED'`,
      [application.id],
    );
    expect(result.rows[0]).toEqual({
      state: "DEAD_LETTER",
      attempt_count: 5,
      last_error_code: "municipal_unavailable",
      delivery_attempts: 5,
    });
    record("INT-13");
  });

  it("INT-14 exposes no HTTP dispatcher or administrative route", async () => {
    const before = await adminPool.query(
      `SELECT count(*)::int AS count FROM public.outbox_events WHERE state IN ('PENDING','RETRYABLE')`,
    );
    const response = await callApi(citizen.token, "/integrations/dispatch", { method: "POST" });
    expect(response.status).toBe(404);
    const after = await adminPool.query(
      `SELECT count(*)::int AS count FROM public.outbox_events WHERE state IN ('PENDING','RETRYABLE')`,
    );
    expect(after.rows[0]?.count).toBe(before.rows[0]?.count);
    record("INT-14");
  });
});
