import { createHash, randomUUID } from "node:crypto";
import { loadEnvFile } from "node:process";
import pg from "pg";

const MAX_ATTEMPTS = 5;

function assertMemoryHeadroom() {
  const output = awaitlessMemoryPressure();
  const match = output.match(/System-wide memory free percentage:\s*(\d+)%/);
  if (!match || Number(match[1]) < 25) {
    throw new Error("memory_guard_below_25_percent");
  }
}

function awaitlessMemoryPressure() {
  const { execFileSync } = process.getBuiltinModule("node:child_process");
  return execFileSync("memory_pressure", [], { encoding: "utf8" });
}

async function withIntegration(pool, operation) {
  const client = await pool.connect();
  let open = false;
  try {
    await client.query("BEGIN");
    open = true;
    await client.query("SET LOCAL ROLE integration_runtime");
    const result = await operation(client);
    await client.query("COMMIT");
    open = false;
    return result;
  } catch (error) {
    if (open) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function claimOutbox(pool, options = {}) {
  const limit = Math.min(Math.max(Number(options.limit ?? 20), 1), 100);
  const leaseSeconds = Math.min(Math.max(Number(options.leaseSeconds ?? 30), 0), 300);
  const workerId = options.workerId ?? `local-outbox-${randomUUID()}`;
  const applicationId = options.applicationId ?? null;
  const updateAppFilter = applicationId ? "AND application_id = $2::uuid" : "";
  const claimAppFilter = applicationId ? "AND application_id = $5::uuid" : "";

  return withIntegration(pool, async (client) => {
    await client.query(
      `UPDATE public.outbox_events
       SET state = 'DEAD_LETTER', locked_by = NULL, lock_token = NULL,
           lease_expires_at = NULL, last_error_code = 'lease_expired_after_max_attempts'
       WHERE state = 'PROCESSING' AND lease_expires_at <= clock_timestamp()
         AND attempt_count >= $1 ${updateAppFilter}`,
      applicationId ? [MAX_ATTEMPTS, applicationId] : [MAX_ATTEMPTS],
    );
    const claimed = await client.query(
      `WITH picked AS (
         SELECT id FROM public.outbox_events
         WHERE attempt_count < $1
           AND (
             (state IN ('PENDING', 'RETRYABLE')
               AND coalesce(next_attempt_at, '-infinity'::timestamptz) <= clock_timestamp())
             OR (state = 'PROCESSING' AND lease_expires_at <= clock_timestamp())
           )
           ${claimAppFilter}
         ORDER BY created_at, id
         FOR UPDATE SKIP LOCKED
         LIMIT $2
       )
       UPDATE public.outbox_events event
       SET state = 'PROCESSING', attempt_count = event.attempt_count + 1,
           locked_by = $3, lock_token = gen_random_uuid(),
           lease_expires_at = clock_timestamp() + make_interval(secs => $4),
           next_attempt_at = NULL, last_error_code = NULL
       FROM picked
       WHERE event.id = picked.id
       RETURNING event.id, event.application_id, event.event_type, event.dedupe_key,
         event.payload, event.attempt_count, event.lock_token, event.lease_expires_at`,
      applicationId
        ? [MAX_ATTEMPTS, limit, workerId, leaseSeconds, applicationId]
        : [MAX_ATTEMPTS, limit, workerId, leaseSeconds],
    );
    return claimed.rows;
  });
}

async function loadMunicipalSnapshot(pool, applicationId) {
  return withIntegration(pool, async (client) => {
    const result = await client.query(
      `SELECT application.id AS application_id, application.local_folio,
         application.administrative_state, application.submitted_at,
         jsonb_build_object(
           'display_name', applicant.display_name,
           'document_type', applicant.document_type,
           'document_number', applicant.document_number,
           'captured_at', applicant.captured_at
         ) AS applicant_snapshot,
         jsonb_build_object(
           'source', property.source,
           'address', property.address,
           'cadastral_code', property.cadastral_code,
           'registry_number', property.registry_number,
           'other_identifier', property.other_identifier,
           'source_state', property.source_state,
           'captured_at', property.captured_at
         ) AS property_snapshot,
         jsonb_build_object(
           'property_type', detail.property_type,
           'current_use', detail.current_use,
           'modification_type', detail.modification_type,
           'description', detail.description,
           'existing_area_m2', detail.existing_area_m2,
           'intervention_area_m2', detail.intervention_area_m2,
           'affects_structure', detail.affects_structure,
           'changes_built_area', detail.changes_built_area,
           'justification', detail.justification,
           'declared_relation', declaration.declared_relation,
           'other_relation_detail', declaration.other_detail,
           'declaration_version', declaration.statement_version,
           'submitted_at', application.submitted_at
         ) AS procedure_snapshot,
         coalesce((
           SELECT jsonb_agg(jsonb_build_object(
             'file_name', attachment.file_name,
             'size_bytes', attachment.size_bytes,
             'media_type', attachment.media_type,
             'content_sha256', attachment.content_sha256,
             'lifecycle_state', attachment.lifecycle_state,
             'upload_state', attachment.upload_state
           ) ORDER BY attachment.created_at, attachment.id)
           FROM public.attachments attachment
           WHERE attachment.application_id = application.id
             AND attachment.lifecycle_state = 'FROZEN'
             AND attachment.upload_state = 'VALIDATED'
         ), '[]'::jsonb) AS attachment_metadata
       FROM public.applications application
       JOIN public.applicant_snapshots applicant ON applicant.application_id = application.id
       JOIN public.property_snapshots property ON property.application_id = application.id
       JOIN public.application_details detail ON detail.application_id = application.id
       JOIN public.applicant_relation_declarations declaration ON declaration.application_id = application.id
       WHERE application.id = $1`,
      [applicationId],
    );
    return result.rows[0] ?? null;
  });
}

function municipalTransition(eventType) {
  const transitions = {
    APPLICATION_SUBMITTED: { state: "SUBMITTED", version: 1 },
    APPLICATION_REVIEW_STARTED: { state: "UNDER_REVIEW", version: 2 },
    APPLICATION_APPROVED: { state: "APPROVED", version: 3 },
    APPLICATION_REJECTED: { state: "REJECTED", version: 3 },
  };
  return transitions[eventType] ?? null;
}

async function deliverMunicipal(pool, event, options) {
  if (options.failAdapter === "municipal") throw new Error("municipal_unavailable");
  const snapshot = await loadMunicipalSnapshot(pool, event.application_id);
  if (!snapshot?.local_folio) throw new Error("municipal_snapshot_unavailable");
  const transition = municipalTransition(event.event_type);
  if (!transition) throw new Error("unsupported_municipal_event");
  const caseId = `MUNI-${snapshot.local_folio}`;

  await withIntegration(pool, async (client) => {
    const prior = await client.query(
      `SELECT current_version FROM integration_sim.municipal_cases
       WHERE application_id = $1 FOR UPDATE`,
      [event.application_id],
    );
    const priorVersion = Number(prior.rows[0]?.current_version ?? 0);
    await client.query(
      `INSERT INTO integration_sim.municipal_cases
         (id, application_id, local_folio, current_state, current_version,
          applicant_snapshot, property_snapshot, procedure_snapshot, attachment_metadata)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb)
       ON CONFLICT (application_id) DO UPDATE SET
         current_state = CASE WHEN EXCLUDED.current_version >= integration_sim.municipal_cases.current_version
           THEN EXCLUDED.current_state ELSE integration_sim.municipal_cases.current_state END,
         current_version = greatest(integration_sim.municipal_cases.current_version, EXCLUDED.current_version),
         updated_at = clock_timestamp()`,
      [
        caseId,
        event.application_id,
        snapshot.local_folio,
        transition.state,
        transition.version,
        JSON.stringify(snapshot.applicant_snapshot),
        JSON.stringify(snapshot.property_snapshot),
        JSON.stringify(snapshot.procedure_snapshot),
        JSON.stringify(snapshot.attachment_metadata),
      ],
    );
    await client.query(
      `INSERT INTO integration_sim.municipal_case_actions
         (outbox_event_id, application_id, action, state_after, state_version,
          applied_to_current_state, occurred_at)
       VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp())
       ON CONFLICT (outbox_event_id) DO NOTHING`,
      [
        event.id,
        event.application_id,
        event.event_type,
        transition.state,
        transition.version,
        transition.version >= priorVersion,
      ],
    );
    await client.query(
      `UPDATE public.municipal_case_references
       SET external_case_id = $2, sync_state = 'SYNCED', last_synced_at = clock_timestamp()
       WHERE application_id = $1`,
      [event.application_id, caseId],
    );
  });
  return { adapter: "municipal", effectId: caseId, idempotencyKey: event.dedupe_key };
}

async function deliverTreasury(pool, event, options) {
  if (options.failAdapter === "treasury") throw new Error("treasury_unavailable");
  const paymentTransactionId = event.payload?.payment_transaction_id;
  if (typeof paymentTransactionId !== "string") throw new Error("payment_event_payload_invalid");
  const payment = await withIntegration(pool, async (client) => {
    const result = await client.query(
      `SELECT transaction.id AS payment_transaction_id, transaction.obligation_id,
         transaction.payment_reference, transaction.amount_cop, transaction.currency,
         transaction.applied_to_obligation, obligation.application_id
       FROM public.payment_transactions transaction
       JOIN public.payment_obligations obligation ON obligation.id = transaction.obligation_id
       WHERE transaction.id = $1`,
      [paymentTransactionId],
    );
    return result.rows[0] ?? null;
  });
  if (
    !payment ||
    !payment.applied_to_obligation ||
    Number(payment.amount_cop) !== 50000 ||
    payment.currency !== "COP"
  ) {
    throw new Error("payment_not_eligible_for_treasury");
  }

  const idempotencyKey = `treasury:${payment.payment_transaction_id}`;
  const externalReference = `TRSY-${payment.payment_transaction_id.replaceAll("-", "").slice(0, 20).toUpperCase()}`;
  await withIntegration(pool, async (client) => {
    await client.query(
      `INSERT INTO integration_sim.treasury_receipts
         (payment_transaction_id, obligation_id, idempotency_key, external_reference,
          amount_cop, currency)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (payment_transaction_id) DO NOTHING`,
      [
        payment.payment_transaction_id,
        payment.obligation_id,
        idempotencyKey,
        externalReference,
        payment.amount_cop,
        payment.currency,
      ],
    );
    const receipt = await client.query(
      `SELECT external_reference, obligation_id, amount_cop, currency
       FROM integration_sim.treasury_receipts WHERE payment_transaction_id = $1`,
      [payment.payment_transaction_id],
    );
    const stored = receipt.rows[0];
    if (
      !stored ||
      stored.obligation_id !== payment.obligation_id ||
      Number(stored.amount_cop) !== 50000 ||
      stored.currency !== "COP"
    ) {
      throw new Error("treasury_idempotency_conflict");
    }
    await client.query(
      `UPDATE public.treasury_reconciliations
       SET state = 'RECONCILED', external_reference = $2, reconciled_at = clock_timestamp()
       WHERE payment_transaction_id = $1`,
      [payment.payment_transaction_id, stored.external_reference],
    );
    await client.query(
      `UPDATE public.applications
       SET reconciliation_state = 'RECONCILED', updated_at = clock_timestamp()
       WHERE id = $1 AND obligation_state = 'SATISFIED'`,
      [payment.application_id],
    );
  });
  return { adapter: "treasury", effectId: externalReference, idempotencyKey };
}

async function recordDelivery(pool, event, result, errorCode) {
  const resultValue = result ? "DELIVERED" : "RETRYABLE";
  const payloadHash = createHash("sha256").update(JSON.stringify(event.payload)).digest("hex");
  await withIntegration(pool, async (client) => {
    if (result?.adapter === "treasury") {
      await client.query(
        `UPDATE public.treasury_reconciliations
         SET state = CASE WHEN $2::text = 'DELIVERED' THEN state ELSE 'PENDING' END
         WHERE payment_transaction_id = $1`,
        [event.payload?.payment_transaction_id, resultValue],
      );
    }
    await client.query(
      `INSERT INTO public.integration_deliveries
         (outbox_event_id, adapter, result, error_code, attempted_at,
          idempotency_key, external_effect_id, payload_sha256)
       VALUES ($1, $2, $3, $4, clock_timestamp(), $5, $6, $7)`,
      [
        event.id,
        result?.adapter ?? (event.event_type === "PAYMENT_APPLIED" ? "treasury" : "municipal"),
        resultValue,
        errorCode,
        result?.idempotencyKey ?? event.dedupe_key,
        result?.effectId ?? null,
        payloadHash,
      ],
    );
    if (result) {
      const acknowledged = await client.query(
        `UPDATE public.outbox_events
         SET state = 'DELIVERED', delivered_at = clock_timestamp(),
             locked_by = NULL, lock_token = NULL, lease_expires_at = NULL,
             last_error_code = NULL
         WHERE id = $1 AND state = 'PROCESSING' AND lock_token = $2`,
        [event.id, event.lock_token],
      );
      if (acknowledged.rowCount !== 1) throw new Error("outbox_lease_lost");
    } else {
      const dead = Number(event.attempt_count) >= MAX_ATTEMPTS;
      const backoffSeconds = Math.min(2 ** Math.max(Number(event.attempt_count) - 1, 0), 60);
      await client.query(
        `UPDATE public.outbox_events
         SET state = $3,
             next_attempt_at = CASE WHEN $3 = 'RETRYABLE'
               THEN clock_timestamp() + make_interval(secs => $4) ELSE NULL END,
             last_error_code = $5, locked_by = NULL, lock_token = NULL,
             lease_expires_at = NULL
         WHERE id = $1 AND state = 'PROCESSING' AND lock_token = $2`,
        [event.id, event.lock_token, dead ? "DEAD_LETTER" : "RETRYABLE", backoffSeconds, errorCode],
      );
    }
  });
  return resultValue;
}

export async function dispatchOutboxBatch(pool, options = {}) {
  assertMemoryHeadroom();
  const claimed = await claimOutbox(pool, options);
  if (options.claimOnly) {
    return { claimed: claimed.map((event) => event.id), delivered: [], retryable: [], crashed: [] };
  }
  const summary = {
    claimed: claimed.map((event) => event.id),
    delivered: [],
    retryable: [],
    crashed: [],
  };
  for (const event of claimed) {
    try {
      const effect =
        event.event_type === "PAYMENT_APPLIED"
          ? await deliverTreasury(pool, event, options)
          : await deliverMunicipal(pool, event, options);
      if (options.crashAfterEffect) {
        summary.crashed.push(event.id);
        continue;
      }
      await recordDelivery(pool, event, effect, null);
      summary.delivered.push(event.id);
    } catch (error) {
      const permission =
        error instanceof Error
          ? error.message.match(/permission denied for (table|sequence|schema) ([a-z0-9_.]+)/i)
          : null;
      const invalidInput =
        error instanceof Error
          ? error.message.match(/invalid input syntax for type ([a-z ]+)/i)
          : null;
      const code = permission
        ? `permission_denied_${permission[1].toLowerCase()}_${permission[2].replaceAll(".", "_")}`
        : invalidInput
          ? `invalid_input_${invalidInput[1].trim().replaceAll(/\s+/g, "_")}`
          : error &&
              typeof error === "object" &&
              "code" in error &&
              /^[0-9A-Z]{5}$/.test(String(error.code))
            ? `sqlstate_${String(error.code).toLowerCase()}`
            : error instanceof Error && /^[a-z0-9_]{1,64}$/.test(error.message)
              ? error.message
              : "integration_error";
      await recordDelivery(pool, event, null, code);
      summary.retryable.push({ id: event.id, code });
    }
  }
  return summary;
}

function parseArguments(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const value = args[index + 1];
    if (arg === "--application-id") {
      if (!/^[0-9a-f-]{36}$/i.test(value ?? "")) throw new Error("invalid_application_id");
      options.applicationId = value;
      index += 1;
    } else if (arg === "--limit") {
      options.limit = Number(value);
      index += 1;
    } else if (arg === "--lease-seconds") {
      options.leaseSeconds = Number(value);
      index += 1;
    } else if (arg === "--claim-only") {
      options.claimOnly = true;
    } else if (arg === "--crash-after-effect") {
      options.crashAfterEffect = true;
    } else if (arg === "--fail-adapter") {
      if (!new Set(["municipal", "treasury"]).has(value)) throw new Error("invalid_adapter");
      options.failAdapter = value;
      index += 1;
    } else {
      throw new Error("unknown_argument");
    }
  }
  if (options.limit !== undefined && (!Number.isInteger(options.limit) || options.limit < 1)) {
    throw new Error("invalid_limit");
  }
  if (
    options.leaseSeconds !== undefined &&
    (!Number.isInteger(options.leaseSeconds) || options.leaseSeconds < 0)
  ) {
    throw new Error("invalid_lease_seconds");
  }
  return options;
}

async function main() {
  loadEnvFile("supabase/.env.local");
  loadEnvFile("supabase/.temp/.env.local.stack");
  const databaseUrl = process.env.APP_DATABASE_URL;
  if (!databaseUrl) throw new Error("local_app_database_url_missing");
  const target = new URL(databaseUrl);
  if (target.hostname !== "127.0.0.1" || target.port !== "23512") {
    throw new Error("refusing_nonlocal_or_nonchallenge_b_database");
  }
  const options = parseArguments(process.argv.slice(2));
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 2,
    connectionTimeoutMillis: 3_000,
  });
  try {
    const summary = await dispatchOutboxBatch(pool, options);
    console.log(JSON.stringify({ target: "local-b-23512", ...summary }));
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    const code =
      error instanceof Error && /^[a-z0-9_]{1,64}$/.test(error.message)
        ? error.message
        : "dispatch_failed";
    console.error(JSON.stringify({ error: code }));
    process.exitCode = 1;
  });
}
