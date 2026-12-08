import { loadEnvFile } from "node:process";
import { appendFileSync } from "node:fs";
import { Pool } from "pg";

loadEnvFile("supabase/.env.local");
loadEnvFile("supabase/.temp/.env.local.stack");

const databaseUrl = process.env.DB_URL ?? process.env.DATABASE_URL;
if (!databaseUrl || !process.env.APP_RUNTIME_PASSWORD) {
  throw new Error("Falta URL local o contraseña generada para app_runtime.");
}
if (!databaseUrl.includes("127.0.0.1") && !databaseUrl.includes("localhost")) {
  throw new Error("Refusing to provision app_runtime outside the isolated local stack.");
}

const pool = new Pool({ connectionString: databaseUrl, max: 1 });
try {
  const escapedPassword = process.env.APP_RUNTIME_PASSWORD.replaceAll("'", "''");
  await pool.query(`ALTER ROLE app_runtime WITH LOGIN PASSWORD '${escapedPassword}'`);
} finally {
  await pool.end();
}

const appUrl = new URL(databaseUrl);
appUrl.username = "app_runtime";
appUrl.password = process.env.APP_RUNTIME_PASSWORD;
appendFileSync("supabase/.temp/.env.local.stack", `APP_DATABASE_URL=${appUrl.toString()}\n`, {
  mode: 0o600,
});

console.log("Rol app_runtime habilitado solo en la base local de este repo.");
