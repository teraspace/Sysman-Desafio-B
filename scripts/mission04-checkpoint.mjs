import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { loadEnvFile } from "node:process";
import { Client } from "pg";

const outputPath = process.argv[2];
if (!outputPath) throw new Error("Usage: node scripts/mission04-checkpoint.mjs <output.json>");
loadEnvFile("supabase/.temp/.env.local.stack");

const databaseUrl = process.env.DB_URL;
if (!databaseUrl) throw new Error("No existe DB_URL local preparado.");
const target = new URL(databaseUrl);
if (target.hostname !== "127.0.0.1" || target.port !== "23512") {
  throw new Error("Refusing checkpoint outside Challenge B local PostgreSQL at 127.0.0.1:23512.");
}

const client = new Client({ connectionString: databaseUrl });
const quoteIdentifier = (value) => `"${value.replaceAll('"', '""')}"`;

await client.connect();
let document;
try {
  await client.query("BEGIN READ ONLY");
  const server = await client.query(
    "SELECT current_database() AS database, inet_server_port() AS port, version() AS version",
  );
  const tables = await client.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
     ORDER BY table_name`,
  );
  const inventory = {};
  for (const { table_name: name } of tables.rows) {
    const identifier = quoteIdentifier(name);
    const snapshot = await client.query(
      `SELECT count(*)::integer AS count,
        md5(coalesce(string_agg(to_jsonb(source)::text, E'\\n' ORDER BY to_jsonb(source)::text), '')) AS digest
       FROM (SELECT * FROM public.${identifier}) source`,
    );
    inventory[name] = snapshot.rows[0];
  }

  const migrationsResult = await client.query(
    "SELECT version FROM supabase_migrations.schema_migrations ORDER BY version",
  );
  const seedResult = await client.query(`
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
  const seedChecks = seedResult.rows[0];
  const storage = await client.query(
    `SELECT count(*)::integer AS count,
      coalesce(sum((metadata->>'size')::bigint), 0)::bigint AS metadata_size_bytes
     FROM storage.objects WHERE bucket_id = 'case-attachments'`,
  );

  document = {
    classification: "observed",
    observed_at: new Date().toISOString(),
    target: { host: target.hostname, port: Number(target.port) },
    database: server.rows[0],
    migrations: migrationsResult.rows.map((row) => row.version),
    public_table_count: tables.rowCount,
    tables: inventory,
    m2_seed_preservation: {
      result: Object.values(seedChecks).every((value) => value === true) ? "PASS" : "FAIL",
      checks: seedChecks,
    },
    storage_objects: storage.rows[0],
    data_rows_or_objects_deleted: false,
  };
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(document, null, 2)}\n`, { mode: 0o600 });
console.log(
  JSON.stringify({
    output: outputPath,
    database: document.database.database,
    target: document.target,
    public_table_count: document.public_table_count,
    m2_seed_preservation: document.m2_seed_preservation.result,
    storage_objects: document.storage_objects.count,
    data_rows_or_objects_deleted: false,
  }),
);
if (document.public_table_count !== 29 || document.m2_seed_preservation.result !== "PASS") {
  process.exitCode = 1;
}
