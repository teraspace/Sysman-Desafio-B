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
  persons: ["id", "person_kind", "display_name", "created_at"],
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
    "source_state",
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
    }),
  );
} finally {
  await pool.end();
}
