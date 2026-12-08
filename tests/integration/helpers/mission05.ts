import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Pool } from "pg";

export type Mission05Actor = {
  subject: string;
  token: string;
  identityId: string;
  personId: string;
  email: string;
  password: string;
  supabase: SupabaseClient;
};

export type Mission05Application = {
  id: string;
  folio: string;
  obligationId: string;
  paymentReference: string;
  applicant: Mission05Actor;
};

export async function createMission05Actor(
  adminPool: Pool,
  apiUrl: string,
  anonKey: string,
  role: "CITIZEN" | "OFFICER",
  label: string,
): Promise<Mission05Actor> {
  const supabase = createClient(apiUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const email = `m05-${label}-${randomUUID()}@example.test`;
  const password = `M05-LocalOnly-${randomUUID()}-Aa9!`;
  const signup = await supabase.auth.signUp({ email, password });
  if (signup.error || !signup.data.user || !signup.data.session) {
    throw new Error(`synthetic_auth_setup_failed_${signup.error?.status ?? "no_session"}`);
  }
  const identityId = randomUUID();
  const personId = randomUUID();
  const connection = await adminPool.connect();
  try {
    await connection.query("BEGIN");
    await connection.query(
      `INSERT INTO public.auth_identities (id, auth_subject, identity_kind, status)
       VALUES ($1, $2, 'HUMAN', 'ACTIVE')`,
      [identityId, signup.data.user.id],
    );
    await connection.query(
      `INSERT INTO public.persons
         (id, person_kind, display_name, created_by_auth_subject)
       VALUES ($1, 'NATURAL', $2, $3)`,
      [
        personId,
        `${role === "OFFICER" ? "Funcionario" : "Ciudadano"} sintético M5`,
        signup.data.user.id,
      ],
    );
    await connection.query(
      `INSERT INTO public.account_person_authorizations
         (auth_identity_id, person_id, basis, status)
       VALUES ($1, $2, $3, 'ACTIVE')`,
      [identityId, personId, role === "OFFICER" ? "OFFICER_ASSIGNMENT" : "SELF"],
    );
    if (role === "OFFICER") {
      await connection.query(
        `INSERT INTO public.officer_scope_assignments
           (auth_identity_id, municipal_scope_code, status)
         VALUES ($1, 'MOSQUERA', 'ACTIVE')`,
        [identityId],
      );
    }
    await connection.query("COMMIT");
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally {
    connection.release();
  }
  return {
    subject: signup.data.user.id,
    token: signup.data.session.access_token,
    identityId,
    personId,
    email,
    password,
    supabase,
  };
}

function folioDigits(): string {
  return String(Math.floor(Math.random() * 900_000) + 100_000);
}

export async function createMission05Application(
  adminPool: Pool,
  applicant: Mission05Actor,
  options: { withOutbox?: boolean } = {},
): Promise<Mission05Application> {
  const id = randomUUID();
  const folio = `MOS-${new Date().getUTCFullYear()}-${folioDigits()}`;
  const createdAt = new Date();
  const attachmentId = randomUUID();
  const connection = await adminPool.connect();
  let obligationId: string;
  let paymentReference: string;
  try {
    await connection.query("BEGIN");
    await connection.query(
      `INSERT INTO public.applications (
         id, applicant_person_id, submitted_by_identity_id, local_folio,
         administrative_state, obligation_state, reconciliation_state, submitted_at
       ) VALUES ($1, $2, $3, $4, 'SUBMITTED', 'OPEN', 'PENDING', $5)`,
      [id, applicant.personId, applicant.identityId, folio, createdAt],
    );
    await connection.query(
      `INSERT INTO public.applicant_snapshots
         (application_id, display_name, document_type, document_number, captured_at)
       VALUES ($1, 'Ciudadano sintético M5', 'OTHER', $2, $3)`,
      [id, `M05-${folioDigits()}`, createdAt],
    );
    await connection.query(
      `INSERT INTO public.property_snapshots
         (application_id, source, address, cadastral_code, source_state, captured_at)
       VALUES ($1, 'MANUAL', $2, NULL, 'PENDING_VERIFICATION', $3)`,
      [id, `Predio ficticio de prueba ${folio}`, createdAt],
    );
    await connection.query(
      `INSERT INTO public.applicant_relation_declarations
         (application_id, declared_relation, statement_version, declared_at, truth_confirmed)
       VALUES ($1, 'OWNER', 'mission05-test-v1', $2, true)`,
      [id, createdAt],
    );
    await connection.query(
      `INSERT INTO public.application_details
         (application_id, property_type, current_use, modification_type,
          description, existing_area_m2, intervention_area_m2, affects_structure,
          changes_built_area, justification)
       VALUES ($1, 'Residencial', 'Vivienda', 'remodeling',
          'Descripción ficticia de integración', 80, 10, false, false,
          'Fixture sintético MISSION_05')`,
      [id],
    );
    await connection.query(
      `INSERT INTO public.attachments
         (id, application_id, storage_key, content_sha256, size_bytes, media_type,
          lifecycle_state, created_at, file_name, upload_state)
       VALUES ($1, $2, $3, $4, 128, 'application/pdf', 'FROZEN', $5,
          'anexo-sintetico-m05.pdf', 'VALIDATED')`,
      [attachmentId, id, `m05-test/${id}/${attachmentId}.pdf`, "a".repeat(64), createdAt],
    );
    await connection.query(
      `INSERT INTO public.administrative_actions
         (application_id, actor_identity_id, action, from_state, to_state, occurred_at)
       VALUES ($1, $2, 'SUBMIT', 'DRAFT', 'SUBMITTED', $3)`,
      [id, applicant.identityId, createdAt],
    );
    const obligation = await connection.query<{ id: string; payment_reference: string }>(
      `INSERT INTO public.payment_obligations
         (application_id, amount_cop, currency, satisfaction_state)
       VALUES ($1, 50000, 'COP', 'OPEN')
       RETURNING id, payment_reference`,
      [id],
    );
    obligationId = obligation.rows[0]!.id;
    paymentReference = obligation.rows[0]!.payment_reference;
    await connection.query(
      `INSERT INTO public.municipal_case_references (application_id, sync_state)
       VALUES ($1, 'PENDING')`,
      [id],
    );
    if (options.withOutbox !== false) {
      await connection.query(
        `INSERT INTO public.outbox_events (application_id, event_type, dedupe_key, state)
         VALUES ($1, 'APPLICATION_SUBMITTED', $2, 'PENDING')`,
        [id, `${folio}:APPLICATION_SUBMITTED:v1`],
      );
    }
    await connection.query("COMMIT");
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally {
    connection.release();
  }
  return { id, folio, obligationId, paymentReference, applicant };
}
