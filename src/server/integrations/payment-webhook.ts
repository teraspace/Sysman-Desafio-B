import { z } from "zod";
import type { PostgresUnitOfWork, TransactionContext } from "@/server/db/unit-of-work";

export type PaymentWebhookEvent = {
  event_id: string;
  transaction_id: string;
  reference: string;
  amount_cop: number;
  currency: string;
  status: "SUCCEEDED" | "PENDING" | "FAILED";
  occurred_at: string;
};

export type PaymentOutcome = "accepted" | "duplicate" | "financial_exception";

export class PaymentWebhookError extends Error {
  constructor(
    readonly status: 401 | 413 | 422 | 503,
    readonly code: string,
  ) {
    super(code);
  }
}

const eventSchema = z
  .object({
    event_id: z.string().trim().min(1).max(160),
    transaction_id: z.string().trim().min(1).max(160),
    reference: z.string().trim().min(1).max(160),
    amount_cop: z.number().int().positive().max(2_000_000_000),
    currency: z.string().regex(/^[A-Z]{3}$/),
    status: z.enum(["SUCCEEDED", "PENDING", "FAILED"]),
    occurred_at: z.string().refine((value) => Number.isFinite(Date.parse(value)), {
      message: "invalid_datetime",
    }),
  })
  .strict();

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

function constantTimeHexEqual(actual: string, expected: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(actual) || actual.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

async function hmac(secret: string, timestamp: string, rawBody: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const prefix = new TextEncoder().encode(`${timestamp}.`);
  const signed = new Uint8Array(prefix.length + rawBody.length);
  signed.set(prefix);
  signed.set(rawBody, prefix.length);
  return hex(await crypto.subtle.sign("HMAC", key, signed));
}

export async function signPaymentWebhook(
  rawBody: Uint8Array,
  timestamp: string,
  secret: string,
): Promise<string> {
  return `v1=${await hmac(secret, timestamp, rawBody)}`;
}

async function sha256(value: Uint8Array | string): Promise<string> {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const ownedBytes = new Uint8Array(bytes.byteLength);
  ownedBytes.set(bytes);
  return hex(await crypto.subtle.digest("SHA-256", ownedBytes.buffer));
}

function canonicalPayload(event: PaymentWebhookEvent): string {
  return JSON.stringify({
    event_id: event.event_id,
    transaction_id: event.transaction_id,
    reference: event.reference,
    amount_cop: event.amount_cop,
    currency: event.currency,
    status: event.status,
    occurred_at: event.occurred_at,
  });
}

export async function readLimitedBody(request: Request, maxBytes = 16_384): Promise<Uint8Array> {
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxBytes) {
    throw new PaymentWebhookError(413, "payload_too_large");
  }
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new PaymentWebhookError(413, "payload_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function recordDelivery(
  transaction: TransactionContext,
  providerEventId: string,
  deliveryDigest: string,
  event: PaymentWebhookEvent,
  timestamp: string,
  outcome: string,
) {
  await transaction.query(
    `INSERT INTO public.webhook_deliveries
       (provider_event_id, delivery_sha256, signature_valid, outcome,
        received_at, event_payload, signed_timestamp)
     VALUES ($1, $2, true, $3, clock_timestamp(), $4::jsonb, to_timestamp($5::double precision))`,
    [providerEventId, deliveryDigest, outcome, event, Number(timestamp)],
  );
}

async function recordDiscrepancy(
  transaction: TransactionContext,
  input: {
    obligationId: string | null;
    paymentTransactionId: string;
    kind: string;
    evidence: Record<string, unknown>;
  },
) {
  await transaction.query(
    `INSERT INTO public.financial_discrepancies
       (obligation_id, payment_transaction_id, kind, state, evidence)
     VALUES ($1, $2, $3, 'OPEN', $4::jsonb)`,
    [input.obligationId, input.paymentTransactionId, input.kind, input.evidence],
  );
}

async function registerProviderEvent(
  transaction: TransactionContext,
  input: {
    paymentTransactionId: string;
    provider: string;
    event: PaymentWebhookEvent;
    payloadDigest: string;
  },
): Promise<string> {
  const inserted = await transaction.query<{ id: string }>(
    `INSERT INTO public.provider_events
       (payment_transaction_id, provider, external_event_id, payload_sha256,
        event_status, received_at, event_payload)
     VALUES ($1, $2, $3, $4, $5, clock_timestamp(), $6::jsonb)
     ON CONFLICT (provider, external_event_id) DO NOTHING
     RETURNING id`,
    [
      input.paymentTransactionId,
      input.provider,
      input.event.event_id,
      input.payloadDigest,
      input.event.status,
      input.event,
    ],
  );
  if (inserted.rows[0]) return inserted.rows[0].id;
  const existing = await transaction.query<{ id: string }>(
    `SELECT id FROM public.provider_events
     WHERE provider = $1 AND external_event_id = $2`,
    [input.provider, input.event.event_id],
  );
  const id = existing.rows[0]?.id;
  if (!id) throw new Error("provider_event_insert_race_unresolved");
  return id;
}

type ExistingTransaction = {
  id: string;
  obligation_id: string | null;
  payment_reference: string;
  amount_cop: number;
  currency: string;
  provider_status: string;
  confirmed_at: string;
  applied_to_obligation: boolean;
};

async function existingTransaction(
  transaction: TransactionContext,
  provider: string,
  externalTransactionId: string,
): Promise<ExistingTransaction | undefined> {
  const result = await transaction.query<ExistingTransaction>(
    `SELECT id, obligation_id, payment_reference, amount_cop, currency,
       provider_status, confirmed_at, applied_to_obligation
     FROM public.payment_transactions
     WHERE provider = $1 AND external_transaction_id = $2
     `,
    [provider, externalTransactionId],
  );
  return result.rows[0];
}

function transactionMismatch(
  existing: ExistingTransaction,
  event: PaymentWebhookEvent,
): string | null {
  if (existing.payment_reference !== event.reference) return "REFERENCE_MISMATCH";
  if (Number(existing.amount_cop) !== event.amount_cop || existing.currency !== event.currency) {
    return "TRANSACTION_DATA_CONFLICT";
  }
  if (existing.provider_status !== event.status) return "TRANSACTION_DATA_CONFLICT";
  return null;
}

async function markReconciliationException(
  transaction: TransactionContext,
  obligationId: string | null,
) {
  if (!obligationId) return;
  await transaction.query(
    `UPDATE public.applications application
     SET reconciliation_state = 'EXCEPTION', updated_at = clock_timestamp()
     FROM public.payment_obligations obligation
     WHERE obligation.id = $1 AND application.id = obligation.application_id`,
    [obligationId],
  );
}

async function persistConflict(
  transaction: TransactionContext,
  input: {
    provider: string;
    event: PaymentWebhookEvent;
    timestamp: string;
    payloadDigest: string;
    deliveryDigest: string;
    existing: ExistingTransaction;
    kind: string;
    canonicalPayloadDigest?: string;
  },
) {
  const providerEventId = await registerProviderEvent(transaction, {
    paymentTransactionId: input.existing.id,
    provider: input.provider,
    event: input.event,
    payloadDigest: input.payloadDigest,
  });
  await recordDelivery(
    transaction,
    providerEventId,
    input.deliveryDigest,
    input.event,
    input.timestamp,
    input.kind,
  );
  await recordDiscrepancy(transaction, {
    obligationId: input.existing.obligation_id,
    paymentTransactionId: input.existing.id,
    kind: input.kind,
    evidence: {
      attempted_event_id: input.event.event_id,
      attempted_transaction_id: input.event.transaction_id,
      attempted_payload: input.event,
      attempted_payload_sha256: input.payloadDigest,
      ...(input.canonicalPayloadDigest
        ? { canonical_payload_sha256: input.canonicalPayloadDigest }
        : {}),
    },
  });
  await markReconciliationException(transaction, input.existing.obligation_id);
}

export type PaymentFaultHook = (stage: "after_financial_writes") => Promise<void> | void;

async function applyEvent(
  transaction: TransactionContext,
  provider: string,
  event: PaymentWebhookEvent,
  payloadDigest: string,
  deliveryDigest: string,
  timestamp: string,
  faultHook?: PaymentFaultHook,
): Promise<{ outcome: PaymentOutcome; classification?: string; obligation_state?: string }> {
  await transaction.query(
    "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1::text, 0))",
    [`provider-event:${provider}:${event.event_id}`],
  );

  const knownEvent = await transaction.query<{
    id: string;
    payment_transaction_id: string;
    payload_sha256: string;
  }>(
    `SELECT id, payment_transaction_id, payload_sha256
     FROM public.provider_events
     WHERE provider = $1 AND external_event_id = $2
     `,
    [provider, event.event_id],
  );
  const known = knownEvent.rows[0];
  if (known) {
    const existing = await transaction.query<ExistingTransaction>(
      `SELECT id, obligation_id, payment_reference, amount_cop, currency,
         provider_status, confirmed_at, applied_to_obligation
       FROM public.payment_transactions WHERE id = $1`,
      [known.payment_transaction_id],
    );
    const canonical = existing.rows[0];
    if (!canonical) throw new Error("provider_event_without_transaction");
    if (known.payload_sha256 === payloadDigest) {
      await recordDelivery(
        transaction,
        known.id,
        deliveryDigest,
        event,
        timestamp,
        "DUPLICATE_EVENT",
      );
      return { outcome: "duplicate", classification: "DUPLICATE_EVENT" };
    }
    await recordDelivery(
      transaction,
      known.id,
      deliveryDigest,
      event,
      timestamp,
      "EVENT_ID_PAYLOAD_CONFLICT",
    );
    await recordDiscrepancy(transaction, {
      obligationId: canonical.obligation_id,
      paymentTransactionId: canonical.id,
      kind: "PAYLOAD_CONFLICT",
      evidence: {
        attempted_event_id: event.event_id,
        attempted_payload: event,
        attempted_payload_sha256: payloadDigest,
        canonical_payload_sha256: known.payload_sha256,
      },
    });
    await markReconciliationException(transaction, canonical.obligation_id);
    await faultHook?.("after_financial_writes");
    return { outcome: "financial_exception", classification: "PAYLOAD_CONFLICT" };
  }

  let existing = await existingTransaction(transaction, provider, event.transaction_id);
  if (existing) {
    const conflict = transactionMismatch(existing, event);
    if (conflict) {
      await persistConflict(transaction, {
        provider,
        event,
        timestamp,
        payloadDigest,
        deliveryDigest,
        existing,
        kind: conflict,
      });
      await faultHook?.("after_financial_writes");
      return { outcome: "financial_exception", classification: conflict };
    }
    const providerEventId = await registerProviderEvent(transaction, {
      paymentTransactionId: existing.id,
      provider,
      event,
      payloadDigest,
    });
    await recordDelivery(
      transaction,
      providerEventId,
      deliveryDigest,
      event,
      timestamp,
      "SAME_TRANSACTION_NEW_EVENT",
    );
    return {
      outcome: "accepted",
      classification: "SAME_TRANSACTION_NEW_EVENT",
      obligation_state: existing.applied_to_obligation ? "SATISFIED" : undefined,
    };
  }

  const obligationLookup = await transaction.query<{
    id: string;
    application_id: string;
  }>(
    `SELECT id, application_id FROM public.payment_obligations
     WHERE payment_reference = $1`,
    [event.reference],
  );
  const obligationKey = obligationLookup.rows[0];
  let obligation:
    | {
        id: string;
        application_id: string;
        amount_cop: number;
        currency: string;
        satisfaction_state: string;
        payment_reference: string;
      }
    | undefined;
  let application:
    | {
        id: string;
        local_folio: string | null;
        submitted_by_identity_id: string;
        administrative_state: string;
      }
    | undefined;

  if (obligationKey) {
    const applicationResult = await transaction.query<
      typeof application extends infer T ? Exclude<T, undefined> : never
    >(
      `SELECT id, local_folio, submitted_by_identity_id, administrative_state
       FROM public.applications WHERE id = $1 FOR UPDATE`,
      [obligationKey.application_id],
    );
    application = applicationResult.rows[0];
    const obligationResult = await transaction.query<Exclude<typeof obligation, undefined>>(
      `SELECT id, application_id, amount_cop, currency, satisfaction_state, payment_reference
       FROM public.payment_obligations WHERE id = $1 FOR UPDATE`,
      [obligationKey.id],
    );
    obligation = obligationResult.rows[0];
  }

  // A different event may have inserted this transaction while this request
  // waited for the application lock (or on a different reference).
  existing = await existingTransaction(transaction, provider, event.transaction_id);
  if (existing) {
    const conflict = transactionMismatch(existing, event);
    if (conflict) {
      await persistConflict(transaction, {
        provider,
        event,
        timestamp,
        payloadDigest,
        deliveryDigest,
        existing,
        kind: conflict,
      });
      await faultHook?.("after_financial_writes");
      return { outcome: "financial_exception", classification: conflict };
    }
    const providerEventId = await registerProviderEvent(transaction, {
      paymentTransactionId: existing.id,
      provider,
      event,
      payloadDigest,
    });
    await recordDelivery(
      transaction,
      providerEventId,
      deliveryDigest,
      event,
      timestamp,
      "SAME_TRANSACTION_NEW_EVENT",
    );
    return {
      outcome: "accepted",
      classification: "SAME_TRANSACTION_NEW_EVENT",
      obligation_state: existing.applied_to_obligation ? "SATISFIED" : undefined,
    };
  }

  let classification: string = "INVALID";
  let discrepancyKind: string | null = null;
  let apply = false;
  if (!obligation) {
    discrepancyKind = "UNMATCHED";
  } else if (event.reference !== obligation.payment_reference) {
    discrepancyKind = "REFERENCE_MISMATCH";
  } else if (event.currency !== obligation.currency || event.currency !== "COP") {
    discrepancyKind = "CURRENCY_MISMATCH";
  } else if (event.status !== "SUCCEEDED") {
    discrepancyKind = "STATUS_UNSUCCESSFUL";
  } else if (event.amount_cop < obligation.amount_cop) {
    classification = "PARTIAL";
    discrepancyKind = "PARTIAL";
  } else if (event.amount_cop > obligation.amount_cop) {
    classification = "OVERPAYMENT";
    discrepancyKind = "OVERPAYMENT";
  } else if (obligation.satisfaction_state === "SATISFIED") {
    classification = "DIFFERENT_TRANSACTION";
    discrepancyKind = "SECOND_TRANSACTION";
  } else if (
    obligation.satisfaction_state === "OPEN" ||
    obligation.satisfaction_state === "EXCEPTION"
  ) {
    classification = "EXACT_VALID";
    apply = true;
  } else {
    discrepancyKind = "UNMATCHED";
  }

  const insertedTransaction = await transaction.query<{ id: string }>(
    `INSERT INTO public.payment_transactions
       (obligation_id, provider, external_transaction_id, amount_cop, currency,
        provider_status, classification, applied_to_obligation, received_at,
        payment_reference, confirmed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, clock_timestamp(), $9, $10::timestamptz)
     ON CONFLICT (provider, external_transaction_id) DO NOTHING
     RETURNING id`,
    [
      obligation?.id ?? null,
      provider,
      event.transaction_id,
      event.amount_cop,
      event.currency,
      event.status,
      classification,
      apply,
      event.reference,
      event.occurred_at,
    ],
  );
  if (!insertedTransaction.rows[0]) {
    const raced = await existingTransaction(transaction, provider, event.transaction_id);
    if (!raced) throw new Error("payment_transaction_insert_race_unresolved");
    const conflict = transactionMismatch(raced, event);
    if (conflict) {
      await persistConflict(transaction, {
        provider,
        event,
        timestamp,
        payloadDigest,
        deliveryDigest,
        existing: raced,
        kind: conflict,
      });
      return { outcome: "financial_exception", classification: conflict };
    }
    const providerEventId = await registerProviderEvent(transaction, {
      paymentTransactionId: raced.id,
      provider,
      event,
      payloadDigest,
    });
    await recordDelivery(
      transaction,
      providerEventId,
      deliveryDigest,
      event,
      timestamp,
      "SAME_TRANSACTION_NEW_EVENT",
    );
    return { outcome: "accepted", classification: "SAME_TRANSACTION_NEW_EVENT" };
  }

  const paymentTransactionId = insertedTransaction.rows[0].id;
  const providerEventId = await registerProviderEvent(transaction, {
    paymentTransactionId,
    provider,
    event,
    payloadDigest,
  });
  await recordDelivery(
    transaction,
    providerEventId,
    deliveryDigest,
    event,
    timestamp,
    apply ? "EXACT_VALID" : (discrepancyKind ?? classification),
  );

  if (discrepancyKind) {
    await recordDiscrepancy(transaction, {
      obligationId: obligation?.id ?? null,
      paymentTransactionId,
      kind: discrepancyKind,
      evidence: { event, payload_sha256: payloadDigest },
    });
    if (obligation) {
      if (discrepancyKind === "SECOND_TRANSACTION") {
        await markReconciliationException(transaction, obligation.id);
      } else if (obligation.satisfaction_state !== "SATISFIED") {
        await transaction.query(
          `UPDATE public.payment_obligations
           SET satisfaction_state = 'EXCEPTION'
           WHERE id = $1 AND satisfaction_state = 'OPEN'`,
          [obligation.id],
        );
        await transaction.query(
          `UPDATE public.applications
           SET obligation_state = 'EXCEPTION', reconciliation_state = 'EXCEPTION',
               updated_at = clock_timestamp()
           WHERE id = $1`,
          [application?.id],
        );
      }
    }
  }

  if (apply && obligation && application) {
    const changed = await transaction.query(
      `UPDATE public.payment_obligations
       SET satisfaction_state = 'SATISFIED', satisfied_at = clock_timestamp()
       WHERE id = $1 AND satisfaction_state IN ('OPEN', 'EXCEPTION')`,
      [obligation.id],
    );
    if (changed.rowCount !== 1) throw new Error("obligation_precondition_changed");
    await transaction.query(
      `UPDATE public.applications
       SET obligation_state = 'SATISFIED', reconciliation_state = 'PENDING',
           updated_at = clock_timestamp()
       WHERE id = $1`,
      [application.id],
    );
    await transaction.query(
      `INSERT INTO public.administrative_actions
         (application_id, actor_identity_id, action, from_state, to_state, occurred_at)
       VALUES ($1, '00000000-0000-4000-8000-000000000055', 'PAYMENT_APPLIED',
         'OPEN', 'SATISFIED', clock_timestamp())`,
      [application.id],
    );
    await transaction.query(
      `INSERT INTO public.treasury_reconciliations
         (obligation_id, payment_transaction_id, idempotency_key, state)
       VALUES ($1, $2, $3, 'PENDING')
       ON CONFLICT (payment_transaction_id) WHERE payment_transaction_id IS NOT NULL DO NOTHING`,
      [obligation.id, paymentTransactionId, `${provider}:${event.transaction_id}`],
    );
    await transaction.query(
      `INSERT INTO public.notifications
         (application_id, recipient_identity_id, notification_type, delivery_state, dedupe_key)
       VALUES ($1, $2, 'PAYMENT_CONFIRMED', 'PENDING', $3)
       ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
      [
        application.id,
        application.submitted_by_identity_id,
        `PAYMENT:${provider}:${event.transaction_id}`,
      ],
    );
    await transaction.query(
      `INSERT INTO public.outbox_events
         (application_id, event_type, dedupe_key, state, payload)
       VALUES ($1, 'PAYMENT_APPLIED', $2, 'PENDING', $3::jsonb)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [
        application.id,
        `${provider}:${event.transaction_id}:PAYMENT_APPLIED:v1`,
        {
          payment_transaction_id: paymentTransactionId,
          obligation_id: obligation.id,
          payment_reference: event.reference,
          amount_cop: event.amount_cop,
          currency: event.currency,
        },
      ],
    );
  }

  await faultHook?.("after_financial_writes");
  return {
    outcome: apply ? "accepted" : "financial_exception",
    classification,
    obligation_state: apply ? "SATISFIED" : obligation?.satisfaction_state,
  };
}

export async function processSignedPaymentWebhook(input: {
  provider: string;
  rawBody: Uint8Array;
  signature: string | undefined;
  signedTimestamp: string | undefined;
  secret: string;
  uow: PostgresUnitOfWork;
  nowMs?: number;
  faultHook?: PaymentFaultHook;
}) {
  if (input.provider !== "sandbox") throw new PaymentWebhookError(422, "unsupported_provider");
  if (!input.secret || input.secret.length < 32) {
    throw new PaymentWebhookError(503, "webhook_not_configured");
  }
  if (input.rawBody.byteLength > 16_384) throw new PaymentWebhookError(413, "payload_too_large");
  const timestamp = input.signedTimestamp ?? "";
  if (!/^\d{10}$/.test(timestamp)) throw new PaymentWebhookError(401, "unauthorized");
  const seconds = Number(timestamp);
  if (Math.abs(Math.floor((input.nowMs ?? Date.now()) / 1000) - seconds) > 300) {
    throw new PaymentWebhookError(401, "unauthorized");
  }
  const signature = input.signature?.match(/^v1=([0-9a-f]{64})$/)?.[1] ?? "";
  const expected = await hmac(input.secret, timestamp, input.rawBody);
  if (!constantTimeHexEqual(signature, expected))
    throw new PaymentWebhookError(401, "unauthorized");

  let decoded: unknown;
  try {
    decoded = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(input.rawBody));
  } catch {
    throw new PaymentWebhookError(422, "invalid_event");
  }
  const parsed = eventSchema.safeParse(decoded);
  if (!parsed.success) throw new PaymentWebhookError(422, "invalid_event");
  const event = parsed.data;
  const [payloadDigest, deliveryDigest] = await Promise.all([
    sha256(canonicalPayload(event)),
    sha256(input.rawBody),
  ]);
  const result = await input.uow.runAsIntegration((transaction) =>
    applyEvent(
      transaction,
      input.provider,
      event,
      payloadDigest,
      deliveryDigest,
      timestamp,
      input.faultHook,
    ),
  );
  return { ...result, event_id: event.event_id };
}
