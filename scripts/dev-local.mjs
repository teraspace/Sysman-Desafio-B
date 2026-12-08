import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

const envFile = "supabase/.temp/.env.local.stack";
let values;
try {
  values = Object.fromEntries(
    readFileSync(envFile, "utf8")
      .split(/\r?\n/)
      .map((line) => line.match(/^([A-Z0-9_]+)=(.*)$/))
      .filter(Boolean)
      .map((match) => [match[1], match[2]]),
  );
} catch {
  throw new Error(
    "Ejecuta npm run db:env y npm run db:provision antes de iniciar el portal local.",
  );
}

const appUrl = values.APP_DATABASE_URL;
if (!appUrl || !["127.0.0.1", "localhost"].includes(new URL(appUrl).hostname)) {
  throw new Error("El Worker solo acepta la URL app_runtime de la pila local de este repositorio.");
}

const child = spawn("./node_modules/.bin/vite", process.argv.slice(2), {
  stdio: "inherit",
  env: {
    ...process.env,
    CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: appUrl,
  },
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
