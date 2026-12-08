import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ignoredDirectories = new Set([
  ".git",
  "node_modules",
  ".wrangler",
  "coverage",
  "playwright-report",
  "test-results",
]);
const ignoredFiles = new Set([".env.local", ".dev.vars", "config.toml", ".env.local.stack"]);
const textExtensions = new Set([
  ".js",
  ".mjs",
  ".ts",
  ".tsx",
  ".json",
  ".jsonc",
  ".toml",
  ".sql",
  ".md",
  ".txt",
  ".yml",
  ".yaml",
  ".css",
  ".html",
  ".log",
  ".vars",
]);
const patterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
  /\bpostgres(?:ql)?:\/\/[^\s/@:]+:[^\s/@]+@/i,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/,
  /\bsb_secret_[A-Za-z0-9_-]{20,}/,
  /(?:["']?[A-Z][A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|ACCESS_KEY|PRIVATE_KEY|SERVICE_ROLE_KEY)["']?\s*[:=]\s*["']?)(?!\[REDACTED\]|<|__|replace-me\b|example\b)[^"'\s,}\]]{8,}/,
];

function scanDirectory(directory, errors) {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    const info = statSync(path);
    if (info.isDirectory()) {
      if (!ignoredDirectories.has(entry)) scanDirectory(path, errors);
      continue;
    }
    if (
      ignoredFiles.has(entry) ||
      (entry !== ".env.example" && !textExtensions.has(path.slice(path.lastIndexOf("."))))
    )
      continue;
    const content = readFileSync(path, "utf8");
    if (patterns.some((pattern) => pattern.test(content)))
      errors.push(relative(process.cwd(), path));
  }
}

function rejectPackagedLocalEnv(directory, errors) {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      rejectPackagedLocalEnv(path, errors);
    } else if (entry.name === ".dev.vars") {
      errors.push(relative(process.cwd(), path));
    }
  }
}

const errors = [];
scanDirectory(process.cwd(), errors);
rejectPackagedLocalEnv(join(process.cwd(), "dist"), errors);

const bundleDirectories = [
  join(process.cwd(), "dist", "client"),
  join(process.cwd(), "dist", "sysman_portal_citizen_local"),
  join(process.cwd(), "dist", "sysman_portal_foundation"),
];
for (const bundleDirectory of bundleDirectories) {
  if (!statSync(bundleDirectory, { throwIfNoEntry: false })) continue;
  const bundleFiles = readdirSync(bundleDirectory).filter((file) =>
    [".js", ".vars"].some((extension) => file.endsWith(extension)),
  );
  for (const file of bundleFiles) {
    const content = readFileSync(join(bundleDirectory, file), "utf8");
    const relativeBundle = relative(process.cwd(), join(bundleDirectory, file));
    const localEnvironmentFiles = [
      ".dev.vars",
      "supabase/.env.local",
      "supabase/.temp/.env.local.stack",
    ];
    for (const localEnvironmentFile of localEnvironmentFiles) {
      if (!existsSync(localEnvironmentFile)) continue;
      const localEnv = readFileSync(localEnvironmentFile, "utf8");
      for (const line of localEnv.split(/\r?\n/)) {
        const match = line.match(/^[A-Z0-9_]+=(.*)$/);
        const value = match?.[1].replace(/^(?:"(.*)"|'(.*)')$/, "$1$2");
        if (value && value.length >= 24 && content.includes(value)) {
          errors.push(`${relativeBundle} contains a local environment value`);
        }
      }
    }
  }
}

if (errors.length) {
  console.error(
    "FOUNDATION-14 failed. Review only the listed path names; secret values are not printed.",
  );
  for (const file of [...new Set(errors)]) console.error(`- ${file}`);
  process.exitCode = 1;
} else {
  console.log("FOUNDATION-14 passed: no credential patterns in source or client bundle.");
}
