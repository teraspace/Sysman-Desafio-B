import { Hono, type Context } from "hono";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { z } from "zod";
import type { HyperdriveBinding } from "@/server/db/pool";
import { PostgresUnitOfWork, type TransactionContext } from "@/server/db/unit-of-work";
import { verifySupabaseAccessToken, type VerifiedIdentity } from "@/security/supabase-jwt";

type OfficerEnv = {
  Bindings: {
    HYPERDRIVE: HyperdriveBinding;
    SUPABASE_URL: string;
    SUPABASE_ANON_KEY: string;
    SUPABASE_ALLOW_HS256_LOOKUP?: string;
  };
  Variables: { identity: VerifiedIdentity; accessToken: string };
};

const api = new Hono<OfficerEnv>();

class OfficerApiError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 500 | 503,
    readonly code: string,
    message = code,
  ) {
    super(message);
  }
}

function unitOfWork(context: Context<OfficerEnv>): PostgresUnitOfWork {
  const provider = {
    async connect() {
      const client = new Client({ connectionString: context.env.HYPERDRIVE.connectionString });
      await client.connect();
      return client;
    },
  };
  return new PostgresUnitOfWork(provider);
}

function authConfig(context: Context<OfficerEnv>) {
  const base = context.env.SUPABASE_URL.replace(/\/$/, "");
  return {
    jwksUrl: `${base}/auth/v1/.well-known/jwks.json`,
    issuer: `${base}/auth/v1`,
    authUrl: base,
    anonKey: context.env.SUPABASE_ANON_KEY,
    allowSymmetricLookup: context.env.SUPABASE_ALLOW_HS256_LOOKUP === "true",
  };
}

function supabaseForUser(context: Context<OfficerEnv>): SupabaseClient {
  return createClient(context.env.SUPABASE_URL, context.env.SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${context.get("accessToken")}` } },
  });
}

function fail(status: OfficerApiError["status"], code: string, message?: string): never {
  throw new OfficerApiError(status, code, message);
}

function databaseCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  return String(error.code);
}

function mapError(error: unknown): OfficerApiError {
  if (error instanceof OfficerApiError) return error;
  if (error instanceof z.ZodError)
    return new OfficerApiError(422, "invalid_input", "Revisa los campos indicados.");
  const code = databaseCode(error);
  if (code === "P0002") return new OfficerApiError(404, "not_found");
  if (code === "42501") return new OfficerApiError(403, "forbidden");
  if (code === "23505" || code === "40001" || code === "40P01")
    return new OfficerApiError(409, "concurrent_change", "La solicitud cambió. Vuelve a cargarla.");
  if (code === "23514" || code === "22023" || code === "23502")
    return new OfficerApiError(
      422,
      "business_rule",
      "La solicitud no cumple las reglas de revisión.",
    );
  return new OfficerApiError(500, "internal_error", "No se pudo completar la operación.");
}

api.use("*", async (context, next) => {
  const header = context.req.header("authorization");
  const match = header?.match(/^Bearer\s+(.+)$/i);
  if (!match) return context.json({ error: "unauthorized" }, 401);
  try {
    const identity = await verifySupabaseAccessToken(match[1]!, authConfig(context));
    context.set("identity", identity);
    context.set("accessToken", match[1]!);
    await next();
  } catch {
    return context.json({ error: "unauthorized" }, 401);
  }
});

api.onError((error, context) => {
  const mapped = mapError(error);
  console.error(
    JSON.stringify({
      event: "officer_api_error",
      route: context.req.path,
      status: mapped.status,
      code:
        error instanceof OfficerApiError
          ? error.code
          : (databaseCode(error) ?? "application_error"),
    }),
  );
  return context.json({ error: mapped.code, message: mapped.message }, mapped.status, {
    "Cache-Control": "no-store",
  });
});

async function requireOfficer(
  transaction: TransactionContext,
  subject: string,
): Promise<{ identity_id: string; display_name: string; municipal_scope_code: string }> {
  const result = await transaction.query<{
    identity_id: string;
    display_name: string;
    municipal_scope_code: string;
  }>(
    `SELECT identity.id AS identity_id, person.display_name, scope.municipal_scope_code
     FROM public.auth_identities identity
     JOIN public.account_person_authorizations assignment
       ON assignment.auth_identity_id = identity.id
      AND assignment.basis = 'OFFICER_ASSIGNMENT' AND assignment.status = 'ACTIVE'
     JOIN public.officer_scope_assignments scope
       ON scope.auth_identity_id = identity.id AND scope.status = 'ACTIVE'
     JOIN public.persons person ON person.id = assignment.person_id
     WHERE identity.auth_subject = $1 AND identity.identity_kind = 'HUMAN'
       AND identity.status = 'ACTIVE'
     ORDER BY scope.municipal_scope_code LIMIT 1`,
    [subject],
  );
  if (!result.rows[0])
    fail(403, "officer_scope_required", "Esta cuenta no tiene un ámbito de funcionario activo.");
  return result.rows[0];
}

function requestKey(context: Context<OfficerEnv>): string {
  const value = context.req.header("Idempotency-Key");
  if (!value || value.length < 16 || value.length > 128) {
    fail(422, "idempotency_key_required", "Envía una clave de idempotencia válida.");
  }
  return value;
}

async function jsonBody(context: Context<OfficerEnv>): Promise<unknown> {
  try {
    return await context.req.json();
  } catch {
    fail(422, "invalid_json", "El cuerpo JSON no es válido.");
  }
}

const uuid = z.string().uuid();
const checkResult = z.enum(["PENDING", "SATISFACTORY", "NOT_SATISFACTORY"]);
const conditionalCheckResult = z.enum([
  "PENDING",
  "SATISFACTORY",
  "NOT_SATISFACTORY",
  "NOT_APPLICABLE",
]);
const reviewInput = z.object({
  identity_result: checkResult,
  relation_result: checkResult,
  representation_result: conditionalCheckResult,
  property_result: checkResult,
  intervention_result: checkResult,
  evidence_result: checkResult,
  manual_property_result: conditionalCheckResult,
  observations: z.string().trim().max(2000).nullable().optional(),
});
const approveInput = z
  .object({ observations: z.string().trim().max(2000).nullable().optional() })
  .default({});
const rejectInput = z.object({ reason: z.string().trim().min(1).max(2000) });

function privateJson(context: Context<OfficerEnv>, body: unknown, status = 200) {
  context.header("Cache-Control", "no-store");
  return context.json(body, status as 200);
}

api.get("/session", async (context) => {
  const identity = context.get("identity");
  const officer = await unitOfWork(context).runAsUser(identity, (transaction) =>
    requireOfficer(transaction, identity.subject),
  );
  return privateJson(context, { role: "OFFICER", ...officer });
});

api.get("/summary", async (context) => {
  const identity = context.get("identity");
  const result = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOfficer(transaction, identity.subject);
    const counts = await transaction.query<{
      submitted: string;
      under_review: string;
      approved: string;
      rejected: string;
    }>(`SELECT
      count(*) FILTER (WHERE administrative_state = 'SUBMITTED')::text AS submitted,
      count(*) FILTER (WHERE administrative_state = 'UNDER_REVIEW')::text AS under_review,
      count(*) FILTER (WHERE administrative_state = 'APPROVED')::text AS approved,
      count(*) FILTER (WHERE administrative_state = 'REJECTED')::text AS rejected
      FROM public.applications WHERE administrative_state <> 'DRAFT'`);
    return counts.rows[0];
  });
  return privateJson(context, { items: result });
});

api.get("/applications", async (context) => {
  const identity = context.get("identity");
  const querySchema = z.object({
    state: z.enum(["SUBMITTED", "UNDER_REVIEW", "APPROVED", "REJECTED"]).optional(),
    q: z.string().trim().max(160).optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    page_size: z.coerce.number().int().min(1).max(50).default(20),
  });
  const filters = querySchema.parse(Object.fromEntries(new URL(context.req.url).searchParams));
  const search = filters.q ? `%${filters.q}%` : null;
  const result = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOfficer(transaction, identity.subject);
    const values = [filters.state ?? null, search];
    const where = `administrative_state <> 'DRAFT'
      AND ($1::text IS NULL OR app.administrative_state = $1)
      AND ($2::text IS NULL OR app.local_folio ILIKE $2
        OR applicant.document_number ILIKE $2
        OR property.address ILIKE $2
        OR coalesce(property.cadastral_code, '') ILIKE $2
        OR coalesce(property.registry_number, '') ILIKE $2)`;
    const from = `FROM public.applications app
      LEFT JOIN public.applicant_snapshots applicant ON applicant.application_id = app.id
      LEFT JOIN public.property_snapshots property ON property.application_id = app.id`;
    const itemsFrom = `${from}
      LEFT JOIN LATERAL (
        SELECT officer_person.display_name
        FROM public.account_person_authorizations staff_assignment
        JOIN public.persons officer_person ON officer_person.id = staff_assignment.person_id
        WHERE staff_assignment.auth_identity_id = app.review_assigned_identity_id
          AND staff_assignment.basis = 'OFFICER_ASSIGNMENT'
          AND staff_assignment.status = 'ACTIVE'
        ORDER BY staff_assignment.person_id
        LIMIT 1
      ) assigned ON true`;
    const count = await transaction.query<{ total: string }>(
      `SELECT count(*)::text AS total ${from} WHERE ${where}`,
      values,
    );
    const items = await transaction.query(
      `SELECT app.id AS application_id, app.local_folio, app.administrative_state,
        app.obligation_state, app.reconciliation_state, app.created_at, app.submitted_at,
        app.review_started_at, app.review_assigned_identity_id,
        applicant.display_name AS applicant_name, applicant.document_number AS applicant_document,
        property.address AS property_address, property.cadastral_code, property.registry_number,
        details.modification_type, assigned.display_name AS assigned_officer_name,
        obligation.satisfaction_state AS financial_state
       ${itemsFrom}
       LEFT JOIN public.application_details details ON details.application_id = app.id
       LEFT JOIN public.payment_obligations obligation ON obligation.application_id = app.id
       WHERE ${where}
       ORDER BY app.submitted_at DESC NULLS LAST, app.id
       LIMIT $3 OFFSET $4`,
      [...values, filters.page_size, (filters.page - 1) * filters.page_size],
    );
    return {
      items: items.rows,
      page: filters.page,
      page_size: filters.page_size,
      total: Number(count.rows[0]?.total ?? 0),
    };
  });
  return privateJson(context, result);
});

api.get("/applications/:applicationId", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const identity = context.get("identity");
  const result = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOfficer(transaction, identity.subject);
    const application = await transaction.query(
      `SELECT app.id AS application_id, app.local_folio, app.municipal_scope_code,
        app.administrative_state, app.obligation_state, app.reconciliation_state,
        app.created_at, app.submitted_at, app.review_started_at, app.reviewed_at,
        app.resolved_at, app.review_assigned_identity_id,
        applicant.display_name AS applicant_name, applicant.document_type AS applicant_document_type,
        applicant.document_number AS applicant_document, person.person_kind AS applicant_kind,
        representative.display_name AS represented_by_name,
        representation.status AS representation_status,
        declaration.declared_relation, declaration.other_detail AS relation_detail,
        property.source AS property_source, property.address AS property_address,
        property.cadastral_code, property.registry_number, property.other_identifier,
        property.source_state AS property_verification_state,
        details.property_type, details.current_use, details.modification_type,
        details.description AS intervention_description, details.existing_area_m2,
        details.intervention_area_m2, details.affects_structure, details.changes_built_area,
        details.justification,
        obligation.amount_cop, obligation.currency, obligation.satisfaction_state AS financial_state,
        obligation.satisfied_at, reference.external_case_id, reference.sync_state,
        treasury.state AS treasury_state, treasury.external_reference AS treasury_reference
       FROM public.applications app
       LEFT JOIN public.applicant_snapshots applicant ON applicant.application_id = app.id
       LEFT JOIN public.persons person ON person.id = app.applicant_person_id
       LEFT JOIN public.applicant_relation_declarations declaration ON declaration.application_id = app.id
       LEFT JOIN public.property_snapshots property ON property.application_id = app.id
       LEFT JOIN public.application_details details ON details.application_id = app.id
       LEFT JOIN public.payment_obligations obligation ON obligation.application_id = app.id
       LEFT JOIN public.municipal_case_references reference ON reference.application_id = app.id
       LEFT JOIN LATERAL (
         SELECT reconciliation.state, reconciliation.external_reference
         FROM public.treasury_reconciliations reconciliation
         WHERE reconciliation.obligation_id = obligation.id
         ORDER BY reconciliation.created_at DESC LIMIT 1
       ) treasury ON true
       LEFT JOIN public.representations representation ON representation.legal_person_id = app.applicant_person_id
         AND representation.status = 'ACTIVE'
       LEFT JOIN public.persons representative ON representative.id = representation.natural_person_id
       WHERE app.id = $1`,
      [applicationId],
    );
    const row = application.rows[0];
    if (!row) return null;
    const attachments = await transaction.query(
      `SELECT id, file_name, size_bytes, media_type, lifecycle_state, upload_state
       FROM public.attachments WHERE application_id = $1 ORDER BY created_at, id`,
      [applicationId],
    );
    const actions = await transaction.query(
      `SELECT action_row.action, action_row.from_state, action_row.to_state,
         action_row.reason, action_row.occurred_at, officer.display_name AS actor_name
       FROM public.administrative_actions action_row
       LEFT JOIN LATERAL (
         SELECT person.display_name
         FROM public.account_person_authorizations assignment
         JOIN public.persons person ON person.id = assignment.person_id
         WHERE assignment.auth_identity_id = action_row.actor_identity_id
           AND assignment.basis = 'OFFICER_ASSIGNMENT'
         ORDER BY person.id
         LIMIT 1
       ) officer ON true
       WHERE action_row.application_id = $1
       ORDER BY action_row.occurred_at, action_row.id`,
      [applicationId],
    );
    const review = await transaction.query(
      `SELECT identity_result, relation_result, representation_result, property_result,
         intervention_result, evidence_result, manual_property_result, conclusion,
         observations, reviewed_at
       FROM public.property_reviews WHERE application_id = $1
       ORDER BY reviewed_at DESC, id DESC LIMIT 1`,
      [applicationId],
    );
    const discrepancies = await transaction.query(
      `SELECT discrepancy.kind, discrepancy.state, discrepancy.created_at
       FROM public.financial_discrepancies discrepancy
       JOIN public.payment_obligations obligation ON obligation.id = discrepancy.obligation_id
       WHERE obligation.application_id = $1
       ORDER BY discrepancy.created_at, discrepancy.id`,
      [applicationId],
    );
    return {
      ...row,
      attachments: attachments.rows,
      actions: actions.rows,
      checklist: review.rows[0] ?? null,
      discrepancies: discrepancies.rows,
    };
  });
  if (!result) fail(404, "not_found");
  return privateJson(context, { item: result });
});

api.get("/applications/:applicationId/attachments/:attachmentId/download", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const attachmentId = uuid.parse(context.req.param("attachmentId"));
  const identity = context.get("identity");
  const attachment = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOfficer(transaction, identity.subject);
    const result = await transaction.query<{ storage_key: string }>(
      `SELECT attachment.storage_key FROM public.attachments attachment
       WHERE attachment.id = $1 AND attachment.application_id = $2
         AND attachment.upload_state = 'VALIDATED'`,
      [attachmentId, applicationId],
    );
    return result.rows[0] ?? null;
  });
  if (!attachment) fail(404, "not_found");
  const { data, error } = await supabaseForUser(context)
    .storage.from("case-attachments")
    .createSignedUrl(attachment.storage_key, 60);
  if (error || !data?.signedUrl) fail(503, "storage_unavailable");
  return privateJson(context, { url: data.signedUrl, expires_in: 60 });
});

api.post("/applications/:applicationId/review", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const key = requestKey(context);
  const identity = context.get("identity");
  const result = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOfficer(transaction, identity.subject);
    const response = await transaction.query<{ result: unknown }>(
      "SELECT public.officer_start_review_command($1, $2) AS result",
      [applicationId, key],
    );
    return response.rows[0]?.result;
  });
  return privateJson(context, { item: result });
});

api.post("/applications/:applicationId/property-review", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const key = requestKey(context);
  const body = reviewInput.parse(await jsonBody(context));
  const identity = context.get("identity");
  const response = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOfficer(transaction, identity.subject);
    const result = await transaction.query<{ result: unknown }>(
      "SELECT public.officer_record_review_command($1, $2, $3::jsonb) AS result",
      [applicationId, key, JSON.stringify(body)],
    );
    return result.rows[0]?.result;
  });
  return privateJson(context, { item: response });
});

api.post("/applications/:applicationId/approve", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const key = requestKey(context);
  const body = approveInput.parse(await jsonBody(context));
  const identity = context.get("identity");
  const response = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOfficer(transaction, identity.subject);
    const result = await transaction.query<{ result: unknown }>(
      "SELECT public.officer_approve_application_command($1, $2, $3::jsonb) AS result",
      [applicationId, key, JSON.stringify(body)],
    );
    return result.rows[0]?.result;
  });
  return privateJson(context, { item: response });
});

api.post("/applications/:applicationId/reject", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const key = requestKey(context);
  const body = rejectInput.parse(await jsonBody(context));
  const identity = context.get("identity");
  const response = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOfficer(transaction, identity.subject);
    const result = await transaction.query<{ result: unknown }>(
      "SELECT public.officer_reject_application_command($1, $2, $3) AS result",
      [applicationId, key, body.reason],
    );
    return result.rows[0]?.result;
  });
  return privateJson(context, { item: response });
});

export { api as officerApi };
