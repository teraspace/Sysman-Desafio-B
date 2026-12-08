import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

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

const output = [
  `DB_URL=${parsed.DB_URL}`,
  `SUPABASE_URL=${parsed.API_URL}`,
  `SUPABASE_ANON_KEY=${parsed.ANON_KEY}`,
].join("\n");
mkdirSync("supabase/.temp", { recursive: true });
writeFileSync("supabase/.temp/.env.local.stack", `${output}\n`, { mode: 0o600 });
writeFileSync(
  ".dev.vars",
  `SUPABASE_URL=${parsed.API_URL}\nSUPABASE_ANON_KEY=${parsed.ANON_KEY}\nSUPABASE_ALLOW_HS256_LOOKUP=true\nCITIZEN_DEBUG=true\n`,
  { mode: 0o600 },
);
console.log("URLs locales guardadas; claves administrativas excluidas del archivo de entorno.");
