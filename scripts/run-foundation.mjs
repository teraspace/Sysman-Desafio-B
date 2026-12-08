import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const localDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Bogota",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const dateDirectory = join("evidence", "foundation", localDate);
mkdirSync(dateDirectory, { recursive: true });
const previousRuns = readdirSync(dateDirectory).filter((name) => /^run-\d+$/.test(name));
const nextRun =
  previousRuns.reduce((highest, name) => Math.max(highest, Number(name.slice(4))), 0) + 1;
const evidenceDirectory = join(dateDirectory, `run-${String(nextRun).padStart(2, "0")}`);
mkdirSync(evidenceDirectory, { recursive: true });
const results = [];
let stackStartAttempted = false;
let stackStopped = false;

function redact(output) {
  return output
    .replace(
      /(["']?[A-Z][A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|KEY)[A-Z0-9_]*["']?\s*[:=]\s*["']?)([^"'`,\s}\]]+)(["']?)/g,
      "$1[REDACTED]$3",
    )
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED_JWT]")
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, "[REDACTED_SECRET_KEY]")
    .replace(/postgres(?:ql)?:\/\/[^\s'"<>]+/g, "[REDACTED_LOCAL_DB_URL]")
    .replace(/(\[REDACTED(?:_[A-Z]+)?\])\]/g, "$1");
}

function run(label, command, args, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...extraEnv },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => {
        output += chunk;
      });
    }
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      const safeOutput = redact(output);
      writeFileSync(join(evidenceDirectory, `${label}.log`), safeOutput, { mode: 0o600 });
      process.stdout.write(safeOutput);
      const result = { label, command: [command, ...args].join(" "), exitCode: code, signal };
      results.push(result);
      if (code === 0) resolve(result);
      else reject(new Error(`${label} failed with exit ${code ?? signal}`));
    });
  });
}

function requireMemoryHeadroom(label) {
  const logPath = join(evidenceDirectory, `${label}.log`);
  const output = readFileSync(logPath, "utf8");
  const match = output.match(/System-wide memory free percentage:\s*(\d+)%/);
  if (!match) throw new Error(`Could not read host memory pressure for ${label}.`);
  const freePercent = Number(match[1]);
  results.push({ label: `${label}-guard`, freePercent, minimumPercent: 25 });
  if (freePercent < 25) {
    throw new Error(`Resource guard stopped Foundation at ${label}: ${freePercent}% memory free.`);
  }
}

async function fingerprint(label) {
  await run(label, process.execPath, [
    "scripts/seed-fingerprint.mjs",
    join(evidenceDirectory, `${label}.json`),
  ]);
}

try {
  await run("resource-before", "memory_pressure", []);
  requireMemoryHeadroom("resource-before");
  await run("ci", "npm", ["run", "ci"]);
  stackStartAttempted = true;
  await run("supabase-start", "npm", ["run", "db:start"]);
  await run("resource-after-start", "memory_pressure", []);
  requireMemoryHeadroom("resource-after-start");
  await run("reset-1", "npm", ["run", "db:reset"]);
  await run("env-1", "npm", ["run", "db:env"]);
  await run("provision-1", "npm", ["run", "db:provision"]);
  await fingerprint("seed-first");
  await run("reset-2", "npm", ["run", "db:reset"]);
  await run("env-2", "npm", ["run", "db:env"]);
  await run("provision-2", "npm", ["run", "db:provision"]);
  await fingerprint("seed-second");
  const firstSeed = readFileSync(join(evidenceDirectory, "seed-first.json"), "utf8");
  const secondSeed = readFileSync(join(evidenceDirectory, "seed-second.json"), "utf8");
  if (firstSeed !== secondSeed)
    throw new Error("FOUNDATION-13 seed fingerprints differ across clean resets.");
  results.push({ label: "seed-repeatability", exitCode: 0 });
  await run("integration-tests", "npm", ["run", "test:integration"]);
  await run("resource-before-stop", "memory_pressure", []);
  requireMemoryHeadroom("resource-before-stop");
  await run("supabase-stop", "npm", ["run", "db:stop"]);
  stackStopped = true;
  await sleep(1_000);
  await run("resource-after-stop", "memory_pressure", []);
  await run("worker-smoke", "npm", ["run", "test:worker"]);
  await run("secrets-final", "npm", ["run", "check:secrets"]);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Foundation verification failed.");
  process.exitCode = 1;
} finally {
  if (stackStartAttempted && !stackStopped) {
    try {
      await run("supabase-stop-cleanup", "npm", ["run", "db:stop"]);
      stackStopped = true;
    } catch {
      console.error(
        "El stack local no confirmó la detención; revisar su estado y no borrar datos.",
      );
    }
  }
  writeFileSync(
    join(evidenceDirectory, "run.json"),
    `${JSON.stringify({ date: localDate, results }, null, 2)}\n`,
    { mode: 0o600 },
  );
}
