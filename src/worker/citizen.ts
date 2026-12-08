import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Hono, type Context } from "hono";
import { Client } from "pg";
import { z } from "zod";
import type { HyperdriveBinding } from "@/server/db/pool";
import { PostgresUnitOfWork, type TransactionContext } from "@/server/db/unit-of-work";
import { SandboxPaymentGateway } from "@/server/integrations/payment-gateway";
import {
  processSignedPaymentWebhook,
  signPaymentWebhook,
} from "@/server/integrations/payment-webhook";
import { verifySupabaseAccessToken, type VerifiedIdentity } from "@/security/supabase-jwt";

type CitizenEnv = {
  Bindings: {
    HYPERDRIVE: HyperdriveBinding;
    SUPABASE_URL: string;
    SUPABASE_ANON_KEY: string;
    SUPABASE_ALLOW_HS256_LOOKUP?: string;
    CITIZEN_DEBUG?: string;
    PAYMENT_WEBHOOK_SECRET?: string;
  };
  Variables: { identity: VerifiedIdentity; accessToken: string };
};

const api = new Hono<CitizenEnv>();

class ApiError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 500 | 503,
    readonly code: string,
    message = code,
  ) {
    super(message);
  }
}

function unitOfWork(context: Context<CitizenEnv>): PostgresUnitOfWork {
  const provider = {
    async connect() {
      const client = new Client({ connectionString: context.env.HYPERDRIVE.connectionString });
      await client.connect();
      return client;
    },
  };
  return new PostgresUnitOfWork(provider, (stage) =>
    debug(context, "citizen_database_transaction", { stage }),
  );
}

function integrationUnitOfWork(context: Context<CitizenEnv>): PostgresUnitOfWork {
  const provider = {
    async connect() {
      const client = new Client({ connectionString: context.env.HYPERDRIVE.connectionString });
      await client.connect();
      return client;
    },
  };
  return new PostgresUnitOfWork(provider, (stage) =>
    debug(context, "integration_database_transaction", { stage }),
  );
}

function supabaseForUser(context: Context<CitizenEnv>): SupabaseClient {
  return createClient(context.env.SUPABASE_URL, context.env.SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${context.get("accessToken")}` } },
  });
}

function authConfig(context: Context<CitizenEnv>) {
  const base = context.env.SUPABASE_URL.replace(/\/$/, "");
  return {
    jwksUrl: `${base}/auth/v1/.well-known/jwks.json`,
    issuer: `${base}/auth/v1`,
    authUrl: base,
    anonKey: context.env.SUPABASE_ANON_KEY,
    allowSymmetricLookup: context.env.SUPABASE_ALLOW_HS256_LOOKUP === "true",
  };
}

async function confirmedAccountEmail(context: Context<CitizenEnv>): Promise<string> {
  const identity = context.get("identity");
  if (identity.claims.email_verified === true && typeof identity.claims.email === "string") {
    return identity.claims.email;
  }
  const base = context.env.SUPABASE_URL.replace(/\/$/, "");
  const response = await fetch(`${base}/auth/v1/user`, {
    headers: {
      apikey: context.env.SUPABASE_ANON_KEY,
      authorization: `Bearer ${context.get("accessToken")}`,
    },
    signal: AbortSignal.timeout(2_500),
  });
  if (!response.ok) fail(401, "unauthorized");
  const user = (await response.json()) as {
    email?: unknown;
    email_confirmed_at?: unknown;
    confirmed_at?: unknown;
  };
  if (
    typeof user.email !== "string" ||
    (user.email_confirmed_at == null && user.confirmed_at == null)
  ) {
    fail(422, "confirmed_email_required", "Confirma tu correo antes de crear el perfil.");
  }
  return user.email;
}

function fail(status: ApiError["status"], code: string, message?: string): never {
  throw new ApiError(status, code, message);
}

function debug(
  context: Context<CitizenEnv>,
  event: string,
  fields: Record<string, unknown> = {},
): void {
  if (context.env.CITIZEN_DEBUG === "true") console.log(JSON.stringify({ event, ...fields }));
}

function pgCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  return String(error.code);
}

function mapError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof z.ZodError)
    return new ApiError(422, "invalid_input", "Revisa los campos indicados.");
  const code = pgCode(error);
  if (code === "23505")
    return new ApiError(409, "duplicate_value", "El documento o recurso ya está registrado.");
  if (code === "23503" || code === "23514" || code === "22023")
    return new ApiError(422, "business_rule", "La solicitud no cumple las reglas del borrador.");
  if (code === "42501")
    return new ApiError(403, "forbidden", "No tienes permiso para esta operación.");
  if (code === "40001" || code === "40P01")
    return new ApiError(409, "concurrent_change", "La solicitud cambió. Vuelve a cargarla.");
  return new ApiError(500, "internal_error", "No se pudo completar la operación.");
}

function normalizedDocument(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function newUuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function relationToDb(value: string): string {
  return (
    {
      owner: "OWNER",
      co_owner: "CO_OWNER",
      authorized_representative: "AUTHORIZED_REPRESENTATIVE",
      other: "OTHER",
    }[value] ?? ""
  );
}

const uuid = z.string().uuid();
const naturalInput = z.object({
  given_names: z.string().trim().min(1).max(100),
  family_names: z.string().trim().min(1).max(100),
  document_type: z.enum(["CC", "PASSPORT", "OTHER"]),
  document_number: z.string().trim().min(1).max(40),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(1).max(40),
  address: z.string().trim().min(1).max(240),
});
const profileInput = z
  .object({
    natural: naturalInput,
    legal: z
      .object({
        name: z.string().trim().min(1).max(160),
        nit: z.string().trim().min(1).max(40),
      })
      .optional(),
  })
  .strict();

const draftInput = z
  .object({
    applicant_person_id: uuid,
    property_id: uuid.nullable(),
    property_source: z.enum(["catalog", "manual_declaration"]),
    declared_relation: z.enum(["owner", "co_owner", "authorized_representative", "other"]),
    other_relation_detail: z.string().trim().max(240).nullable(),
    truth_confirmed: z.boolean().default(false),
    manual_property: z
      .object({
        address: z.string().trim().max(180),
        identifier_type: z.enum(["cadastral_code", "registry_number", "other"]),
        identifier_value: z.string().trim().max(80),
      })
      .nullable(),
    intervention: z.object({
      property_type: z.string().max(80),
      current_use: z.string().max(80),
      modification_type: z.enum([
        "remodeling",
        "interior_layout",
        "facade",
        "structural",
        "extension",
        "other",
      ]),
      description: z.string().max(4000),
      existing_area_m2: z.number().min(0).nullable(),
      intervention_area_m2: z.number().min(0).nullable(),
      affects_structure: z.boolean(),
      changes_built_area: z.boolean(),
      justification: z.string().max(2000),
    }),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.declared_relation === "other" && !value.other_relation_detail?.trim()) {
      context.addIssue({
        code: "custom",
        path: ["other_relation_detail"],
        message: "Describe la relación indicada como otra.",
      });
    }
    if (value.property_source === "catalog" && !value.property_id) {
      context.addIssue({
        code: "custom",
        path: ["property_id"],
        message: "Selecciona un predio del catálogo.",
      });
    }
    if (value.property_source === "manual_declaration") {
      if (value.property_id !== null || !value.manual_property) {
        context.addIssue({
          code: "custom",
          path: ["manual_property"],
          message: "Completa la identificación manual del predio.",
        });
        return;
      }
      const item = value.manual_property;
      if (!item.address.trim() || !item.identifier_value.trim()) {
        context.addIssue({
          code: "custom",
          path: ["manual_property"],
          message: "Indica dirección e identificador del predio.",
        });
      }
      if (item.identifier_type === "cadastral_code" && !/^\d{25}$/.test(item.identifier_value)) {
        context.addIssue({
          code: "custom",
          path: ["manual_property", "identifier_value"],
          message: "La ficha catastral debe tener exactamente 25 dígitos.",
        });
      }
    }
  });

type DraftInput = z.infer<typeof draftInput>;

function safeFileName(fileName: string): string {
  const cleaned = fileName
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return cleaned || "soporte";
}

async function requireOwnedDraft(
  transaction: TransactionContext,
  applicationId: string,
  subject: string,
  lock = false,
): Promise<void> {
  const result = await transaction.query(
    `SELECT app.id FROM public.applications app
     JOIN public.auth_identities identity ON identity.id = app.submitted_by_identity_id
     WHERE app.id = $1 AND identity.auth_subject = $2 AND app.administrative_state = 'DRAFT'
     ${lock ? "FOR UPDATE OF app" : ""}`,
    [applicationId, subject],
  );
  if (!result.rowCount) fail(404, "not_found");
}

async function persistDraft(
  transaction: TransactionContext,
  subject: string,
  input: DraftInput,
  applicationId?: string,
): Promise<string> {
  const profile = await transaction.query<{ id: string }>(
    `SELECT identity.id FROM public.auth_identities identity
     JOIN public.account_person_authorizations access_grant ON access_grant.auth_identity_id = identity.id
     WHERE identity.auth_subject = $1 AND identity.status = 'ACTIVE'
       AND access_grant.person_id = $2 AND access_grant.status = 'ACTIVE'`,
    [subject, input.applicant_person_id],
  );
  if (!profile.rowCount) fail(403, "applicant_not_authorized");

  let property: {
    id: string;
    address: string;
    cadastral_code: string | null;
    registry_number: string | null;
  } | null = null;
  if (input.property_source === "catalog") {
    const result = await transaction.query<{
      id: string;
      address: string;
      cadastral_code: string | null;
      registry_number: string | null;
    }>(
      `SELECT property.id, property.address, property.cadastral_code, property.registry_number
       FROM public.properties property
       JOIN public.property_relationships relation ON relation.property_id = property.id
       JOIN public.account_person_authorizations access_grant ON access_grant.person_id = relation.person_id
       JOIN public.auth_identities identity ON identity.id = access_grant.auth_identity_id
       WHERE property.id = $1 AND relation.person_id = $2
         AND access_grant.status = 'ACTIVE' AND identity.auth_subject = $3`,
      [input.property_id, input.applicant_person_id, subject],
    );
    property = result.rows[0] ?? null;
    if (!property)
      fail(
        422,
        "property_not_linked",
        "El predio no aparece vinculado con el solicitante elegido.",
      );
  }

  let id = applicationId;
  if (id) {
    await requireOwnedDraft(transaction, id, subject, true);
    const updated = await transaction.query(
      `UPDATE public.applications
       SET applicant_person_id = $2, property_id = $3, updated_at = now()
       WHERE id = $1 AND administrative_state = 'DRAFT'`,
      [id, input.applicant_person_id, property?.id ?? null],
    );
    if (!updated.rowCount) fail(409, "draft_not_editable");
  } else {
    const identity = await transaction.query<{ id: string }>(
      "SELECT id FROM public.auth_identities WHERE auth_subject = $1 AND status = 'ACTIVE' AND identity_kind = 'HUMAN'",
      [subject],
    );
    if (!identity.rows[0]) fail(403, "profile_required");
    id = newUuid();
    const created = await transaction.query(
      `INSERT INTO public.applications (
        id, applicant_person_id, submitted_by_identity_id, property_id, administrative_state,
        obligation_state, reconciliation_state
      ) VALUES ($1, $2, $3, $4, 'DRAFT', 'NOT_CREATED', 'NOT_STARTED')`,
      [id, input.applicant_person_id, identity.rows[0].id, property?.id ?? null],
    );
    if (!created.rowCount) fail(500, "draft_create_failed");
  }

  await transaction.query(
    `INSERT INTO public.application_details (
      application_id, property_type, current_use, modification_type, description,
      existing_area_m2, intervention_area_m2, affects_structure, changes_built_area, justification, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
    ON CONFLICT (application_id) DO UPDATE SET
      property_type = EXCLUDED.property_type, current_use = EXCLUDED.current_use,
      modification_type = EXCLUDED.modification_type, description = EXCLUDED.description,
      existing_area_m2 = EXCLUDED.existing_area_m2, intervention_area_m2 = EXCLUDED.intervention_area_m2,
      affects_structure = EXCLUDED.affects_structure, changes_built_area = EXCLUDED.changes_built_area,
      justification = EXCLUDED.justification, updated_at = now()`,
    [
      id,
      input.intervention.property_type,
      input.intervention.current_use,
      input.intervention.modification_type,
      input.intervention.description,
      input.intervention.existing_area_m2,
      input.intervention.intervention_area_m2,
      input.intervention.affects_structure,
      input.intervention.changes_built_area,
      input.intervention.justification,
    ],
  );

  const manual = input.property_source === "manual_declaration" ? input.manual_property : null;
  const otherIdentifier =
    manual?.identifier_type === "other" ? `other:${manual.identifier_value}` : null;
  const cadastralCode =
    property?.cadastral_code ??
    (manual?.identifier_type === "cadastral_code" ? manual.identifier_value : null);
  const registryNumber =
    property?.registry_number ??
    (manual?.identifier_type === "registry_number" ? manual.identifier_value : null);
  await transaction.query(
    `INSERT INTO public.property_snapshots (
      application_id, source, address, cadastral_code, registry_number, source_state, captured_at, other_identifier
    ) VALUES ($1, $2, $3, $4, $5, $6, now(), $7)
    ON CONFLICT (application_id) DO UPDATE SET
      source = EXCLUDED.source, address = EXCLUDED.address, cadastral_code = EXCLUDED.cadastral_code,
      registry_number = EXCLUDED.registry_number, other_identifier = EXCLUDED.other_identifier,
      source_state = EXCLUDED.source_state, captured_at = now()`,
    [
      id,
      property ? "CATALOG" : "MANUAL",
      property?.address ?? manual?.address ?? "",
      cadastralCode,
      registryNumber,
      property ? "VERIFIED" : "PENDING_VERIFICATION",
      otherIdentifier,
    ],
  );

  await transaction.query(
    `INSERT INTO public.applicant_relation_declarations (
      application_id, declared_relation, other_detail, statement_version, declared_at, truth_confirmed
    ) VALUES ($1, $2, $3, 'demo-v1', now(), $4)
    ON CONFLICT (application_id) DO UPDATE SET
      declared_relation = EXCLUDED.declared_relation, other_detail = EXCLUDED.other_detail,
      declared_at = now(), truth_confirmed = EXCLUDED.truth_confirmed`,
    [
      id,
      relationToDb(input.declared_relation),
      input.declared_relation === "other" ? input.other_relation_detail : null,
      input.truth_confirmed,
    ],
  );

  const applicant = await transaction.query<{
    display_name: string;
    document_type: string;
    normalized_number: string;
  }>(
    `SELECT person.display_name, document.document_type, document.normalized_number
     FROM public.persons person JOIN public.person_documents document ON document.person_id = person.id
     WHERE person.id = $1 ORDER BY document.document_type LIMIT 1`,
    [input.applicant_person_id],
  );
  if (!applicant.rows[0]) fail(422, "applicant_document_required");
  await transaction.query(
    `INSERT INTO public.applicant_snapshots (application_id, display_name, document_type, document_number, captured_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (application_id) DO UPDATE SET display_name = EXCLUDED.display_name,
       document_type = EXCLUDED.document_type, document_number = EXCLUDED.document_number, captured_at = now()`,
    [
      id,
      applicant.rows[0].display_name,
      applicant.rows[0].document_type,
      applicant.rows[0].normalized_number,
    ],
  );
  return id;
}

api.use("*", async (context, next) => {
  const header = context.req.header("authorization");
  const match = header?.match(/^Bearer\s+(.+)$/i);
  if (!match) return context.json({ error: "unauthorized" }, 401);
  try {
    debug(context, "citizen_auth_verification", { stage: "start", route: context.req.path });
    const identity = await verifySupabaseAccessToken(match[1]!, authConfig(context));
    debug(context, "citizen_auth_verification", { stage: "complete", route: context.req.path });
    context.set("identity", identity);
    context.set("accessToken", match[1]!);
    await next();
  } catch {
    return context.json({ error: "unauthorized" }, 401);
  }
});

api.onError((error, context) => {
  const mapped = mapError(error);
  const constraint =
    error && typeof error === "object" && "constraint" in error
      ? String(error.constraint).slice(0, 80)
      : undefined;
  console.error(
    JSON.stringify({
      event: "citizen_api_error",
      route: context.req.path,
      status: mapped.status,
      code:
        error instanceof z.ZodError
          ? "zod_validation"
          : error instanceof ApiError
            ? error.code
            : (pgCode(error) ?? "application_error"),
      error_name: error instanceof Error ? error.name : "unknown",
      ...(constraint ? { constraint } : {}),
      ...(error instanceof z.ZodError
        ? { fields: error.issues.map((issue) => issue.path.join(".")).slice(0, 12) }
        : {}),
    }),
  );
  return context.json({ error: mapped.code, message: mapped.message }, mapped.status);
});

api.get("/profile", async (context) => {
  const identity = context.get("identity");
  debug(context, "citizen_profile_get", { stage: "query_start" });
  return unitOfWork(context).runAsUser(identity, async (transaction) => {
    const result = await transaction.query<{
      id: string;
      person_kind: string;
      display_name: string;
      contact_email: string | null;
      contact_phone: string | null;
      contact_address: string | null;
      document_type: string;
      normalized_number: string;
      basis: string;
    }>(
      `SELECT person.id, person.person_kind, person.display_name, person.contact_email,
        person.contact_phone, person.contact_address, document.document_type,
        document.normalized_number, access_grant.basis
       FROM public.auth_identities identity
       JOIN public.account_person_authorizations access_grant ON access_grant.auth_identity_id = identity.id
       JOIN public.persons person ON person.id = access_grant.person_id
       JOIN public.person_documents document ON document.person_id = person.id
       WHERE identity.auth_subject = $1 AND identity.status = 'ACTIVE' AND access_grant.status = 'ACTIVE'
       ORDER BY person.created_at, document.document_type`,
      [identity.subject],
    );
    debug(context, "citizen_profile_get", { stage: "query_complete", rows: result.rowCount });
    const people = new Map<
      string,
      {
        person_id: string;
        person_kind: string;
        display_name: string;
        contact_email: string | null;
        contact_phone: string | null;
        contact_address: string | null;
        basis: string;
        documents: Array<{ type: string; number: string }>;
      }
    >();
    for (const row of result.rows) {
      const person = people.get(row.id) ?? {
        person_id: row.id,
        person_kind: row.person_kind,
        display_name: row.display_name,
        contact_email: row.contact_email,
        contact_phone: row.contact_phone,
        contact_address: row.contact_address,
        basis: row.basis,
        documents: [],
      };
      person.documents.push({ type: row.document_type, number: row.normalized_number });
      people.set(row.id, person);
    }
    debug(context, "citizen_profile_get", { stage: "response_ready", people: people.size });
    return context.json({ items: [...people.values()] });
  });
});

api.post("/profile", async (context) => {
  const input = profileInput.parse(await context.req.json());
  const identity = context.get("identity");
  const accountEmail = await confirmedAccountEmail(context);
  if (accountEmail.toLowerCase() !== input.natural.email.toLowerCase()) {
    fail(422, "confirmed_email_required", "El perfil debe usar el correo confirmado de la cuenta.");
  }
  const naturalName = `${input.natural.given_names} ${input.natural.family_names}`.trim();
  if (naturalName.length > 160) fail(422, "name_too_long");
  const naturalNumber = normalizedDocument(input.natural.document_number);
  if (!naturalNumber) fail(422, "invalid_document");

  let registrationStage = "auth_identity";
  let created: string[];
  try {
    created = await unitOfWork(context).runAsUser(identity, async (transaction) => {
      debug(context, "citizen_profile_registration", { stage: "auth_identity_start" });
      const authIdentityId = newUuid();
      const authIdentity = await transaction.query(
        `INSERT INTO public.auth_identities (id, auth_subject, identity_kind, status)
       VALUES ($1, $2, 'HUMAN', 'ACTIVE') ON CONFLICT (auth_subject) DO NOTHING`,
        [authIdentityId, identity.subject],
      );
      if (!authIdentity.rowCount) fail(409, "profile_already_exists");

      registrationStage = "natural_person";
      debug(context, "citizen_profile_registration", { stage: "auth_identity_complete" });
      const naturalId = newUuid();
      const natural = await transaction.query(
        `INSERT INTO public.persons (
        id, person_kind, display_name, created_by_auth_subject, contact_email, contact_phone, contact_address
      ) VALUES ($1, 'NATURAL', $2, $3, $4, $5, $6)`,
        [
          naturalId,
          naturalName,
          identity.subject,
          input.natural.email.toLowerCase(),
          input.natural.phone,
          input.natural.address,
        ],
      );
      if (!natural.rowCount) fail(500, "profile_create_failed");
      registrationStage = "natural_document";
      debug(context, "citizen_profile_registration", { stage: "natural_person_complete" });
      await transaction.query(
        `INSERT INTO public.person_documents (person_id, document_type, normalized_number) VALUES ($1, $2, $3)`,
        [naturalId, input.natural.document_type, naturalNumber],
      );
      registrationStage = "self_authorization";
      debug(context, "citizen_profile_registration", { stage: "natural_document_complete" });
      await transaction.query(
        `INSERT INTO public.account_person_authorizations (auth_identity_id, person_id, basis, status)
       VALUES ($1, $2, 'SELF', 'ACTIVE')`,
        [authIdentityId, naturalId],
      );
      debug(context, "citizen_profile_registration", { stage: "self_authorization_complete" });

      const personIds = [naturalId];
      if (input.legal) {
        const nit = normalizedDocument(input.legal.nit);
        if (!nit) fail(422, "invalid_nit");
        registrationStage = "legal_person";
        debug(context, "citizen_profile_registration", { stage: "legal_person_start" });
        const legalId = newUuid();
        const legal = await transaction.query(
          `INSERT INTO public.persons (id, person_kind, display_name, created_by_auth_subject)
         VALUES ($1, 'LEGAL', $2, $3)`,
          [legalId, input.legal.name, identity.subject],
        );
        if (!legal.rowCount) fail(500, "legal_profile_create_failed");
        registrationStage = "legal_document";
        debug(context, "citizen_profile_registration", { stage: "legal_person_complete" });
        await transaction.query(
          `INSERT INTO public.person_documents (person_id, document_type, normalized_number)
         VALUES ($1, 'NIT', $2)`,
          [legalId, nit],
        );
        registrationStage = "representation";
        debug(context, "citizen_profile_registration", { stage: "legal_document_complete" });
        await transaction.query(
          `INSERT INTO public.representations (natural_person_id, legal_person_id, status, evidence_ref)
         VALUES ($1, $2, 'ACTIVE', 'SYNTHETIC_REGISTRATION')`,
          [naturalId, legalId],
        );
        registrationStage = "legal_authorization";
        debug(context, "citizen_profile_registration", { stage: "representation_complete" });
        await transaction.query(
          `INSERT INTO public.account_person_authorizations (auth_identity_id, person_id, basis, status)
         VALUES ($1, $2, 'SYNTHETIC_REPRESENTATION', 'ACTIVE')`,
          [authIdentityId, legalId],
        );
        personIds.push(legalId);
        debug(context, "citizen_profile_registration", { stage: "legal_authorization_complete" });
      }
      return personIds;
    });
  } catch (error) {
    const safeMessage =
      error instanceof Error
        ? error.message
            .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
            .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, "[uuid]")
            .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[JWT]")
            .replace(/\b\d{6,}\b/g, "[digits]")
            .slice(0, 120)
        : "unknown";
    console.error(
      JSON.stringify({
        event: "citizen_profile_registration_failed",
        stage: registrationStage,
        code: pgCode(error) ?? "application_error",
        message: safeMessage,
      }),
    );
    throw error;
  }
  return context.json(
    { person_ids: created, representation: input.legal ? "synthetic" : null },
    201,
  );
});

api.get("/properties", async (context) => {
  const query = z.string().trim().min(1).max(80).parse(context.req.query("query"));
  const type = z
    .enum(["cadastral_code", "registry_number", "linked_person"])
    .parse(context.req.query("type"));
  if (type === "cadastral_code" && !/^\d{25}$/.test(query))
    fail(422, "invalid_cadastral_code", "La ficha debe contener exactamente 25 dígitos.");
  const normalized = type === "linked_person" ? normalizedDocument(query) : query;
  const identity = context.get("identity");
  return unitOfWork(context).runAsUser(identity, async (transaction) => {
    const result = await transaction.query<{
      property_id: string;
      address: string;
      cadastral_code: string | null;
      registry_number: string | null;
    }>(
      `SELECT DISTINCT property.id AS property_id, property.address, property.cadastral_code, property.registry_number
       FROM public.properties property
       JOIN public.property_relationships relation ON relation.property_id = property.id
       JOIN public.account_person_authorizations access_grant ON access_grant.person_id = relation.person_id
       JOIN public.auth_identities identity ON identity.id = access_grant.auth_identity_id
       LEFT JOIN public.person_documents document ON document.person_id = relation.person_id
       WHERE identity.auth_subject = $1 AND identity.status = 'ACTIVE' AND access_grant.status = 'ACTIVE'
         AND (($2 = 'cadastral_code' AND property.cadastral_code = $3)
           OR ($2 = 'registry_number' AND lower(property.registry_number) = lower($3))
           OR ($2 = 'linked_person' AND document.normalized_number = $4))
       ORDER BY property.address`,
      [identity.subject, type, query, normalized],
    );
    return context.json({
      items: result.rows.map((row) => ({
        property_id: row.property_id,
        address: row.address,
        cadastral_code: row.cadastral_code,
        registry_number: row.registry_number,
        source: "catalog",
        verification_state: "verified_in_demo_catalog",
      })),
    });
  });
});

api.get("/applications", async (context) => {
  const identity = context.get("identity");
  return unitOfWork(context).runAsUser(identity, async (transaction) => {
    const result = await transaction.query(
      `SELECT app.id AS application_id, app.local_folio, app.administrative_state,
        app.obligation_state, app.reconciliation_state, coalesce(reference.sync_state, 'NOT_QUEUED') AS sync_state,
        app.created_at, app.submitted_at
       FROM public.applications app
       LEFT JOIN public.municipal_case_references reference ON reference.application_id = app.id
       WHERE app.submitted_by_identity_id = (
         SELECT identity.id FROM public.auth_identities identity WHERE identity.auth_subject = $1
       )
       ORDER BY app.created_at DESC`,
      [identity.subject],
    );
    return context.json({ items: result.rows });
  });
});

api.get("/notifications", async (context) => {
  const identity = context.get("identity");
  return unitOfWork(context).runAsUser(identity, async (transaction) => {
    const result = await transaction.query(
      `SELECT notification.id, notification.notification_type, notification.delivery_state,
        notification.created_at, app.local_folio
       FROM public.notifications notification
       JOIN public.auth_identities identity ON identity.id = notification.recipient_identity_id
       JOIN public.applications app ON app.id = notification.application_id
       WHERE identity.auth_subject = $1 ORDER BY notification.created_at DESC LIMIT 100`,
      [identity.subject],
    );
    return context.json({ items: result.rows });
  });
});

api.post("/applications", async (context) => {
  const input = draftInput.parse(await context.req.json());
  const identity = context.get("identity");
  const id = await unitOfWork(context).runAsUser(identity, (transaction) =>
    persistDraft(transaction, identity.subject, input),
  );
  return context.json(
    { application_id: id, administrative_state: "DRAFT", created_at: new Date().toISOString() },
    201,
  );
});

api.get("/applications/:applicationId", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const identity = context.get("identity");
  return unitOfWork(context).runAsUser(identity, async (transaction) => {
    const result = await transaction.query<Record<string, unknown>>(
      `SELECT app.id AS application_id, app.applicant_person_id, app.property_id,
        app.local_folio, app.administrative_state, app.obligation_state,
        app.reconciliation_state, coalesce(reference.sync_state, 'NOT_QUEUED') AS sync_state,
        reference.external_case_id, obligation.payment_reference,
        obligation.amount_cop AS obligation_amount_cop,
        obligation.currency AS obligation_currency,
        obligation.satisfaction_state AS financial_state,
        app.created_at, app.submitted_at, app.review_started_at, app.reviewed_at, app.resolved_at,
        detail.property_type, detail.current_use,
        detail.modification_type, detail.description, detail.existing_area_m2,
        detail.intervention_area_m2, detail.affects_structure, detail.changes_built_area,
        detail.justification, snapshot.source AS property_source, snapshot.address,
        snapshot.cadastral_code, snapshot.registry_number, snapshot.other_identifier,
        snapshot.source_state, declaration.declared_relation, declaration.other_detail,
        declaration.truth_confirmed, applicant.display_name AS applicant_name,
        applicant.document_type AS applicant_document_type,
        applicant.document_number AS applicant_document_number
       FROM public.applications app
       LEFT JOIN public.application_details detail ON detail.application_id = app.id
       LEFT JOIN public.property_snapshots snapshot ON snapshot.application_id = app.id
       LEFT JOIN public.applicant_relation_declarations declaration ON declaration.application_id = app.id
       LEFT JOIN public.applicant_snapshots applicant ON applicant.application_id = app.id
       LEFT JOIN public.municipal_case_references reference ON reference.application_id = app.id
       LEFT JOIN public.payment_obligations obligation ON obligation.application_id = app.id
       WHERE app.id = $1`,
      [applicationId],
    );
    const application = result.rows[0];
    if (!application) fail(404, "not_found");
    const attachments = await transaction.query<{
      id: string;
      file_name: string | null;
      size_bytes: number;
      media_type: string;
      lifecycle_state: string;
      upload_state: string;
      created_at: string;
    }>(
      `SELECT attachment.id, attachment.file_name, attachment.size_bytes, attachment.media_type,
        attachment.lifecycle_state, attachment.upload_state, attachment.created_at
       FROM public.attachments attachment WHERE attachment.application_id = $1 ORDER BY attachment.created_at`,
      [applicationId],
    );
    const history = await transaction.query(
      `SELECT action, from_state, to_state, reason, occurred_at
       FROM public.administrative_actions
       WHERE application_id = $1 AND action IN ('SUBMIT', 'START_REVIEW', 'APPROVE', 'REJECT')
       ORDER BY occurred_at, id`,
      [applicationId],
    );
    return context.json(
      { ...application, attachments: attachments.rows, actions: history.rows },
      200,
      {
        "Cache-Control": "no-store",
      },
    );
  });
});

api.get("/applications/:applicationId/payment-obligation", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const identity = context.get("identity");
  return unitOfWork(context).runAsUser(identity, async (transaction) => {
    const result = await transaction.query<{
      application_id: string;
      local_folio: string | null;
      amount_cop: number;
      currency: string;
      payment_reference: string;
      financial_state: string;
      reconciliation_state: string;
      sync_state: string;
      external_case_id: string | null;
    }>(
      `SELECT application.id AS application_id, application.local_folio,
         obligation.amount_cop, obligation.currency, obligation.payment_reference,
         obligation.satisfaction_state AS financial_state,
         application.reconciliation_state,
         coalesce(reference.sync_state, 'NOT_QUEUED') AS sync_state,
         reference.external_case_id
       FROM public.applications application
       JOIN public.payment_obligations obligation ON obligation.application_id = application.id
       LEFT JOIN public.municipal_case_references reference ON reference.application_id = application.id
       WHERE application.id = $1`,
      [applicationId],
    );
    const obligation = result.rows[0];
    if (!obligation) fail(404, "not_found");
    return context.json({ ...obligation, concept: "Tasa de estudio" }, 200, {
      "Cache-Control": "no-store",
    });
  });
});

api.post("/applications/:applicationId/payments/simulate", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const identity = context.get("identity");
  const secret = context.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret || secret.length < 32) fail(503, "payment_simulator_not_configured");

  const obligation = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    const result = await transaction.query<{
      application_id: string;
      local_folio: string | null;
      payment_reference: string;
      amount_cop: number;
      currency: string;
      satisfaction_state: string;
    }>(
      `SELECT application.id AS application_id, application.local_folio,
         obligation.payment_reference, obligation.amount_cop, obligation.currency,
         obligation.satisfaction_state
       FROM public.applications application
       JOIN public.payment_obligations obligation ON obligation.application_id = application.id
       WHERE application.id = $1`,
      [applicationId],
    );
    const item = result.rows[0];
    if (!item) fail(404, "not_found");
    if (item.satisfaction_state !== "OPEN") fail(409, "payment_not_pending");
    return item;
  });

  const confirmation = await new SandboxPaymentGateway().createPaymentConfirmation({
    payment_reference: obligation.payment_reference,
    amount_cop: obligation.amount_cop,
    currency: obligation.currency,
  });
  const rawBody = new TextEncoder().encode(JSON.stringify(confirmation));
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = await signPaymentWebhook(rawBody, timestamp, secret);
  const result = await processSignedPaymentWebhook({
    provider: "sandbox",
    rawBody,
    signature,
    signedTimestamp: timestamp,
    secret,
    uow: integrationUnitOfWork(context),
  });

  return context.json(
    {
      simulated: true,
      outcome: result.outcome,
      classification: result.classification,
      transaction_id: confirmation.transaction_id,
      event_id: confirmation.event_id,
      payment_reference: obligation.payment_reference,
      amount_cop: obligation.amount_cop,
      currency: obligation.currency,
      financial_state: result.obligation_state ?? obligation.satisfaction_state,
    },
    200,
    { "Cache-Control": "no-store" },
  );
});

api.patch("/applications/:applicationId", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const input = draftInput.parse(await context.req.json());
  const identity = context.get("identity");
  await unitOfWork(context).runAsUser(identity, (transaction) =>
    persistDraft(transaction, identity.subject, input, applicationId),
  );
  return context.json({ application_id: applicationId, administrative_state: "DRAFT" });
});

api.post("/applications/:applicationId/submit", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const idempotencyKey = z.string().min(16).max(128).parse(context.req.header("Idempotency-Key"));
  const identity = context.get("identity");
  const result = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    const submitted = await transaction.query(
      "SELECT * FROM public.submit_citizen_application($1, $2)",
      [applicationId, idempotencyKey],
    );
    return submitted.rows[0];
  });
  return context.json(result, 201);
});

const uploadInput = z
  .object({
    filename: z.string().trim().min(1).max(120),
    declared_content_type: z.enum(["application/pdf", "image/jpeg", "image/png"]),
    size_bytes: z
      .number()
      .int()
      .min(1)
      .max(5 * 1024 * 1024),
  })
  .strict();

api.post("/applications/:applicationId/attachments/upload-intents", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const input = uploadInput.parse(await context.req.json());
  const identity = context.get("identity");
  const attachmentId = newUuid();
  const path = `${identity.subject}/${applicationId}/${attachmentId}/${safeFileName(input.filename)}`;
  await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOwnedDraft(transaction, applicationId, identity.subject, true);
    const count = await transaction.query<{ count: number }>(
      "SELECT count(*)::integer AS count FROM public.attachments WHERE application_id = $1",
      [applicationId],
    );
    if ((count.rows[0]?.count ?? 0) >= 5)
      fail(422, "attachment_limit", "Una solicitud admite máximo cinco archivos.");
    await transaction.query(
      `INSERT INTO public.attachments (
        id, application_id, storage_key, size_bytes, media_type, lifecycle_state, file_name, upload_state
      ) VALUES ($1, $2, $3, $4, $5, 'DRAFT', $6, 'PENDING_UPLOAD')`,
      [
        attachmentId,
        applicationId,
        path,
        input.size_bytes,
        input.declared_content_type,
        safeFileName(input.filename),
      ],
    );
  });

  const storage = supabaseForUser(context);
  const { data, error } = await storage.storage
    .from("case-attachments")
    .createSignedUploadUrl(path, { upsert: false });
  if (error || !data?.token) {
    await unitOfWork(context).runAsUser(identity, (transaction) =>
      transaction.query(
        "UPDATE public.attachments SET upload_state = 'SIGN_FAILED' WHERE id = $1 AND upload_state = 'PENDING_UPLOAD'",
        [attachmentId],
      ),
    );
    fail(
      503,
      "storage_unavailable",
      "No se pudo preparar la carga. Puedes retirar el intento y volver a probar.",
    );
  }
  return context.json(
    {
      attachment_id: attachmentId,
      path,
      upload_token: data.token,
      expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
    },
    201,
  );
});

function detectFileType(bytes: Uint8Array): string | null {
  if (bytes.length >= 5 && new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-")
    return "application/pdf";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "image/jpeg";
  if (
    bytes.length >= 8 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)
  )
    return "image/png";
  return null;
}

function extensionMatches(fileName: string | null, mediaType: string): boolean {
  const ext = fileName?.toLowerCase().split(".").pop();
  return (
    (mediaType === "application/pdf" && ext === "pdf") ||
    (mediaType === "image/jpeg" && (ext === "jpg" || ext === "jpeg")) ||
    (mediaType === "image/png" && ext === "png")
  );
}

api.post("/applications/:applicationId/attachments/:attachmentId/complete", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const attachmentId = uuid.parse(context.req.param("attachmentId"));
  const identity = context.get("identity");
  const found = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOwnedDraft(transaction, applicationId, identity.subject, true);
    const result = await transaction.query<{
      storage_key: string;
      size_bytes: number;
      media_type: string;
      file_name: string | null;
    }>(
      `SELECT storage_key, size_bytes, media_type, file_name FROM public.attachments
       WHERE id = $1 AND application_id = $2 AND lifecycle_state = 'DRAFT' AND upload_state = 'PENDING_UPLOAD'`,
      [attachmentId, applicationId],
    );
    if (!result.rows[0]) fail(404, "not_found");
    return result.rows[0];
  });

  const storage = supabaseForUser(context);
  const { data, error } = await storage.storage
    .from("case-attachments")
    .download(found.storage_key);
  if (error || !data)
    fail(422, "uploaded_object_missing", "El archivo no aparece en el almacenamiento privado.");
  const bytes = new Uint8Array(await data.arrayBuffer());
  const detected = detectFileType(bytes);
  const valid =
    bytes.length === found.size_bytes &&
    bytes.length <= 5 * 1024 * 1024 &&
    detected === found.media_type &&
    extensionMatches(found.file_name, detected ?? "");
  if (!valid || !detected) {
    await unitOfWork(context).runAsUser(identity, (transaction) =>
      transaction.query(
        `UPDATE public.attachments SET upload_state = 'REJECTED'
       WHERE id = $1 AND application_id = $2 AND lifecycle_state = 'DRAFT' AND upload_state = 'PENDING_UPLOAD'`,
        [attachmentId, applicationId],
      ),
    );
    fail(
      415,
      "invalid_file_content",
      "El contenido real, tamaño o extensión del archivo no coincide.",
    );
  }
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
  const verified = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOwnedDraft(transaction, applicationId, identity.subject, true);
    const result = await transaction.query(
      `UPDATE public.attachments SET upload_state = 'VALIDATED', content_sha256 = $3, media_type = $4
       WHERE id = $1 AND application_id = $2 AND lifecycle_state = 'DRAFT' AND upload_state = 'PENDING_UPLOAD'`,
      [attachmentId, applicationId, digest, detected],
    );
    return Boolean(result.rowCount);
  });
  if (!verified) fail(409, "attachment_changed", "El anexo cambió mientras se validaba.");
  return context.json({
    attachment_id: attachmentId,
    status: "VALIDATED",
    media_type: detected,
    size_bytes: bytes.length,
  });
});

api.get("/applications/:applicationId/attachments/:attachmentId/download", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const attachmentId = uuid.parse(context.req.param("attachmentId"));
  const identity = context.get("identity");
  const attachment = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    const result = await transaction.query<{ storage_key: string; upload_state: string }>(
      `SELECT attachment.storage_key, attachment.upload_state FROM public.attachments attachment
       JOIN public.applications app ON app.id = attachment.application_id
       WHERE attachment.id = $1 AND app.id = $2`,
      [attachmentId, applicationId],
    );
    return result.rows[0] ?? null;
  });
  if (!attachment || attachment.upload_state !== "VALIDATED") fail(404, "not_found");
  const { data, error } = await supabaseForUser(context)
    .storage.from("case-attachments")
    .createSignedUrl(attachment.storage_key, 60);
  if (error || !data?.signedUrl) fail(503, "storage_unavailable");
  return context.json({ url: data.signedUrl, expires_in: 60 });
});

api.delete("/applications/:applicationId/attachments/:attachmentId", async (context) => {
  const applicationId = uuid.parse(context.req.param("applicationId"));
  const attachmentId = uuid.parse(context.req.param("attachmentId"));
  const identity = context.get("identity");
  const storageKey = await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOwnedDraft(transaction, applicationId, identity.subject, true);
    const result = await transaction.query<{ storage_key: string }>(
      `UPDATE public.attachments SET upload_state = 'DELETE_PENDING'
       WHERE id = $1 AND application_id = $2 AND lifecycle_state = 'DRAFT'
       RETURNING storage_key`,
      [attachmentId, applicationId],
    );
    if (!result.rows[0]) fail(404, "not_found");
    return result.rows[0].storage_key;
  });

  const storage = supabaseForUser(context);
  const { error } = await storage.storage.from("case-attachments").remove([storageKey]);
  if (error) fail(503, "storage_delete_pending", "El borrado quedó pendiente para recuperación.");

  await unitOfWork(context).runAsUser(identity, async (transaction) => {
    await requireOwnedDraft(transaction, applicationId, identity.subject, true);
    await transaction.query(
      "DELETE FROM public.attachments WHERE id = $1 AND application_id = $2 AND upload_state = 'DELETE_PENDING'",
      [attachmentId, applicationId],
    );
  });
  return context.body(null, 204);
});

export { api as citizenApi, ApiError };
