import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

function readLocalValues(path) {
  try {
    return Object.fromEntries(
      readFileSync(path, "utf8")
        .split(/\r?\n/)
        .map((line) => line.match(/^([A-Z0-9_]+)=(.*)$/))
        .filter(Boolean)
        .map((match) => [match[1], match[2]]),
    );
  } catch {
    return {};
  }
}

const existingStackValues = readLocalValues("supabase/.temp/.env.local.stack");
const result = execFileSync(
  "./node_modules/.bin/supabase",
  ["status", "--env", "--output-format", "text"],
  {
    encoding: "utf8",
    env: { ...process.env, SUPABASE_EXPERIMENTAL_STACK: "1" },
  },
);
const parsed = Object.fromEntries(
  result
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Z0-9_]+)=(.*)$/))
    .filter(Boolean)
    .map((match) => [match[1], match[2].replace(/^(["'])(.*)\1$/, "$2")]),
);
if (!parsed.DB_URL || !parsed.API_URL || !parsed.ANON_KEY) {
  throw new Error("Supabase local status omitted expected URL or public anon key.");
}

mkdirSync("supabase/.temp", { recursive: true });
const webhookSecretPath = "supabase/.temp/.payment-webhook-secret";
const webhookSecretVariable = "PAYMENT_WEBHOOK_SECRET";
const paymentWebhookSecret = existsSync(webhookSecretPath)
  ? readFileSync(webhookSecretPath, "utf8").trim()
  : randomBytes(32).toString("hex");
if (paymentWebhookSecret.length < 32) {
  throw new Error("El secreto HMAC local no cumple el tamaño mínimo.");
}
if (!existsSync(webhookSecretPath)) {
  writeFileSync(webhookSecretPath, `${paymentWebhookSecret}\n`, { mode: 0o600, flag: "wx" });
}

const output = [
  `DB_URL=${parsed.DB_URL}`,
  `SUPABASE_URL=${parsed.API_URL}`,
  `SUPABASE_ANON_KEY=${parsed.ANON_KEY}`,
  `${webhookSecretVariable}=${paymentWebhookSecret}`,
  ...(existingStackValues.APP_DATABASE_URL
    ? [`APP_DATABASE_URL=${existingStackValues.APP_DATABASE_URL}`]
    : []),
].join("\n");
writeFileSync("supabase/.temp/.env.local.stack", `${output}\n`, { mode: 0o600 });
writeFileSync(
  ".dev.vars",
  `SUPABASE_URL=${parsed.API_URL}\nSUPABASE_ANON_KEY=${parsed.ANON_KEY}\nSUPABASE_ALLOW_HS256_LOOKUP=true\nCITIZEN_DEBUG=true\n${webhookSecretVariable}=${paymentWebhookSecret}\n`,
  { mode: 0o600 },
);
console.log("URLs locales guardadas; claves administrativas excluidas del archivo de entorno.");
