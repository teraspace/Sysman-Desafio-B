import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const envPath = "supabase/.env.local";
const templatePath = "supabase/config.toml.template";
let local = {};

if (existsSync(envPath)) {
  const source = readFileSync(envPath, "utf8");
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) local[match[1]] = match[2];
  }
}

local.SUPABASE_DB_PASSWORD ??= randomBytes(32).toString("hex");
local.SUPABASE_JWT_SECRET ??= randomBytes(48).toString("base64url");
local.APP_RUNTIME_PASSWORD ??= randomBytes(32).toString("hex");
writeFileSync(
  envPath,
  Object.entries(local)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n") + "\n",
  { mode: 0o600 },
);

const template = readFileSync(templatePath, "utf8");
const config = template
  .replace("__LOCAL_DB_PASSWORD__", local.SUPABASE_DB_PASSWORD)
  .replace("__LOCAL_JWT_SECRET__", local.SUPABASE_JWT_SECRET);
writeFileSync("supabase/config.toml", config, { mode: 0o600 });
console.log("Configuración local aislada preparada; secretos guardados fuera de Git.");
