import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { loadEnvFile } from "node:process";
import { Pool } from "pg";

const [label, outputPath] = process.argv.slice(2);
if (!label || !outputPath)
  throw new Error("Usage: node scripts/citizen-checkpoint.mjs <pre|post> <output.json>");
loadEnvFile("supabase/.temp/.env.local.stack");

const databaseUrl = process.env.DB_URL;
if (!databaseUrl) throw new Error("No existe DB_URL local preparado.");
const parsedUrl = new URL(databaseUrl);
if (!["127.0.0.1", "localhost"].includes(parsedUrl.hostname) || parsedUrl.port !== "23512") {
  throw new Error(
    "Refusing checkpoint outside the existing Challenge B local PostgreSQL endpoint.",
  );
}

const tables = {
  auth_identities: ["id", "auth_subject", "identity_kind", "status", "created_at"],
  persons: [
    "id",
    "person_kind",
    "display_name",
    "created_at",
    "created_by_auth_subject",
    "contact_email",
    "contact_phone",
    "contact_address",
  ],
  person_documents: ["id", "person_id", "document_type", "normalized_number", "created_at"],
  account_person_authorizations: [
    "id",
    "auth_identity_id",
    "person_id",
    "basis",
    "status",
    "created_at",
  ],
  representations: [
    "id",
    "natural_person_id",
    "legal_person_id",
    "status",
    "evidence_ref",
    "created_at",
  ],
  properties: ["id", "cadastral_code", "registry_number", "address", "created_at"],
  property_relationships: ["id", "property_id", "person_id", "relationship_type", "created_at"],
  applications: [
    "id",
    "applicant_person_id",
    "submitted_by_identity_id",
    "property_id",
    "local_folio",
    "administrative_state",
    "obligation_state",
    "reconciliation_state",
    "created_at",
    "submitted_at",
  ],
  property_snapshots: [
    "application_id",
    "source",
    "address",
    "cadastral_code",
    "registry_number",
    "other_identifier",
    "source_state",
    "captured_at",
  ],
  applicant_relation_declarations: [
    "application_id",
    "declared_relation",
    "other_detail",
    "statement_version",
    "declared_at",
    "truth_confirmed",
  ],
  application_details: [
    "application_id",
    "property_type",
    "current_use",
    "modification_type",
    "description",
    "existing_area_m2",
    "intervention_area_m2",
    "affects_structure",
    "changes_built_area",
    "justification",
    "updated_at",
  ],
  applicant_snapshots: [
    "application_id",
    "display_name",
    "document_type",
    "document_number",
    "captured_at",
  ],
  attachments: [
    "id",
    "application_id",
    "storage_key",
    "content_sha256",
    "size_bytes",
    "media_type",
    "lifecycle_state",
    "created_at",
    "file_name",
    "upload_state",
  ],
  administrative_actions: [
    "id",
    "application_id",
    "actor_identity_id",
    "action",
    "from_state",
    "to_state",
    "occurred_at",
  ],
  payment_obligations: [
    "id",
    "application_id",
    "amount_cop",
    "currency",
    "satisfaction_state",
    "created_at",
    "satisfied_at",
  ],
  outbox_events: [
    "id",
    "application_id",
    "event_type",
    "dedupe_key",
    "state",
    "attempt_count",
    "created_at",
  ],
  notifications: [
    "id",
    "application_id",
    "recipient_identity_id",
    "notification_type",
    "delivery_state",
    "created_at",
  ],
  case_folio_counters: ["folio_year", "last_number"],
  submission_requests: ["id", "application_id", "idempotency_key", "local_folio", "created_at"],
};

const pool = new Pool({ connectionString: databaseUrl, max: 1 });
try {
  const server = await pool.query(
    "SELECT current_database() AS database, inet_server_port() AS port, version() AS version",
  );
  const result = {};
  for (const [table, columns] of Object.entries(tables)) {
    const projection = columns.join(", ");
    const snapshot = await pool.query(
      `SELECT count(*)::integer AS count,
        md5(coalesce(string_agg(to_jsonb(source)::text, E'\\n' ORDER BY to_jsonb(source)::text), '')) AS digest
       FROM (SELECT ${projection} FROM public.${table}) source`,
    );
    result[table] = snapshot.rows[0];
  }
  const history = await pool.query(
    "SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS exists",
  );
  let migrations = [];
  if (history.rows[0]?.exists) {
    const versions = await pool.query(
      "SELECT version FROM supabase_migrations.schema_migrations ORDER BY version",
    );
    migrations = versions.rows.map((row) => row.version);
  }
  const seedResult = await pool.query(`
    SELECT
      (SELECT count(*) = 1 FROM public.auth_identities WHERE id = '10000000-0000-4000-8000-000000000001' AND auth_subject = '11000000-0000-4000-8000-000000000001' AND identity_kind = 'HUMAN' AND status = 'ACTIVE') AS auth_identity,
      (SELECT count(*) = 3 FROM public.persons WHERE (id, person_kind, display_name) IN (('20000000-0000-4000-8000-000000000001', 'NATURAL', 'CIUDADANA FICTICIA UNO'), ('20000000-0000-4000-8000-000000000002', 'NATURAL', 'CIUDADANO FICTICIO DOS'), ('20000000-0000-4000-8000-000000000003', 'LEGAL', 'ENTIDAD DEMO SINTETICA'))) AS persons,
      (SELECT count(*) = 3 FROM public.person_documents WHERE (id, normalized_number) IN (('21000000-0000-4000-8000-000000000001', 'DEMO-DOC-0001'), ('21000000-0000-4000-8000-000000000002', 'DEMO-DOC-0002'), ('21000000-0000-4000-8000-000000000003', 'DEMO-NIT-0001'))) AS person_documents,
      (SELECT count(*) = 3 FROM public.account_person_authorizations WHERE id IN ('22000000-0000-4000-8000-000000000001', '22000000-0000-4000-8000-000000000002', '22000000-0000-4000-8000-000000000003') AND status = 'ACTIVE') AS account_authorizations,
      (SELECT count(*) = 1 FROM public.representations WHERE id = '23000000-0000-4000-8000-000000000001' AND status = 'ACTIVE' AND evidence_ref = 'SYNTHETIC-SEED-REP-001') AS representation,
      (SELECT count(*) = 2 FROM public.properties WHERE id IN ('30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002')) AS properties,
      (SELECT count(*) = 3 FROM public.property_relationships WHERE id IN ('31000000-0000-4000-8000-000000000001', '31000000-0000-4000-8000-000000000002', '31000000-0000-4000-8000-000000000003')) AS property_relationships,
      (SELECT count(*) = 1 FROM public.applications WHERE id = '40000000-0000-4000-8000-000000000001' AND local_folio = 'MOS-2026-000001' AND administrative_state = 'UNDER_REVIEW' AND obligation_state = 'SATISFIED') AS application,
      (SELECT count(*) = 1 FROM public.property_snapshots WHERE application_id = '40000000-0000-4000-8000-000000000001' AND source = 'CATALOG' AND source_state = 'VERIFIED') AS property_snapshot,
      (SELECT count(*) = 1 FROM public.applicant_relation_declarations WHERE application_id = '40000000-0000-4000-8000-000000000001' AND declared_relation = 'AUTHORIZED_REPRESENTATIVE') AS relation_declaration,
      (SELECT count(*) = 1 FROM public.attachments WHERE id = '41000000-0000-4000-8000-000000000001' AND lifecycle_state = 'FROZEN' AND upload_state = 'VALIDATED') AS attachment,
      (SELECT count(*) = 2 FROM public.administrative_actions WHERE id IN ('43000000-0000-4000-8000-000000000001', '43000000-0000-4000-8000-000000000002')) AS administrative_actions,
      (SELECT count(*) = 1 FROM public.payment_obligations WHERE id = '50000000-0000-4000-8000-000000000001' AND amount_cop = 50000 AND satisfaction_state = 'SATISFIED') AS payment_obligation,
      (SELECT count(*) = 1 FROM public.outbox_events WHERE id = '60000000-0000-4000-8000-000000000001' AND state = 'RETRYABLE') AS outbox_event,
      (SELECT count(*) = 1 FROM public.notifications WHERE id = '62000000-0000-4000-8000-000000000001' AND notification_type = 'PAYMENT_CONFIRMED') AS notification
  `);
  const seedPreservation = seedResult.rows[0];
  const seedPreservationPassed = Object.values(seedPreservation).every((value) => value === true);
  const storageObjects = await pool.query(
    "SELECT count(*)::integer AS count, coalesce(sum((metadata->>'size')::bigint), 0) AS metadata_size_bytes FROM storage.objects WHERE bucket_id = 'case-attachments'",
  );
  const document = {
    label,
    observed_at: new Date().toISOString(),
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    database: {
      name: server.rows[0].database,
      server_port: server.rows[0].port,
      client_host: parsedUrl.hostname,
      client_port: Number(parsedUrl.port),
      version: server.rows[0].version,
    },
    migrations,
    tables: result,
    m2_seed_preservation: {
      result: seedPreservationPassed ? "PASS" : "FAIL",
      checks: seedPreservation,
    },
    storage_objects: storageObjects.rows[0],
  };
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(document, null, 2)}\n`, { mode: 0o600 });
  console.log(
    JSON.stringify({
      label,
      output: outputPath,
      database: document.database.name,
      port: document.database.port,
      migrations,
      table_count: Object.keys(result).length,
      m2_seed_preservation: seedPreservationPassed ? "PASS" : "FAIL",
      storage_objects: storageObjects.rows[0].count,
    }),
  );
  if (!seedPreservationPassed) process.exitCode = 1;
} finally {
  await pool.end();
}
