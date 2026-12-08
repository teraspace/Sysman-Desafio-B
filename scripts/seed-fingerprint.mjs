import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { Pool } from "pg";

process.loadEnvFile("supabase/.temp/.env.local.stack");
const databaseUrl = process.env.DB_URL;
const outputPath = process.argv[2];
if (!databaseUrl || !outputPath) throw new Error("Uso: node seed-fingerprint.mjs <output.json>");
if (!databaseUrl.includes("127.0.0.1") && !databaseUrl.includes("localhost")) {
  throw new Error("Refusing to fingerprint anything outside the local project stack.");
}

const tables = [
  "auth_identities",
  "persons",
  "person_documents",
  "account_person_authorizations",
  "representations",
  "properties",
  "property_relationships",
  "applications",
  "property_snapshots",
  "applicant_relation_declarations",
  "attachments",
  "property_reviews",
  "administrative_actions",
  "payment_obligations",
  "payment_transactions",
  "provider_events",
  "webhook_deliveries",
  "financial_discrepancies",
  "treasury_reconciliations",
  "municipal_case_references",
  "outbox_events",
  "integration_deliveries",
  "notifications",
];
const pool = new Pool({ connectionString: databaseUrl, max: 1 });
try {
  const counts = {};
  const digests = {};
  for (const table of tables) {
    const result = await pool.query(
      `SELECT to_jsonb(row_data)::text AS row_json FROM public.${table} row_data ORDER BY to_jsonb(row_data)::text`,
    );
    counts[table] = result.rowCount;
    digests[table] = createHash("sha256")
      .update(result.rows.map((row) => row.row_json).join("\n"))
      .digest("hex");
  }
  writeFileSync(outputPath, `${JSON.stringify({ counts, digests }, null, 2)}\n`, { mode: 0o600 });
  console.log(`Fingerprint reproducible escrito: ${outputPath}`);
} finally {
  await pool.end();
}
