import { spawnSync } from "node:child_process";
import { readdirSync, statSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";

function run(script, args = []) {
  const result = spawnSync(process.execPath, [resolve(script), ...args], {
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function removeLocalDevVars(directory) {
  let removed = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      removed += removeLocalDevVars(path);
    } else if (entry.name === ".dev.vars") {
      unlinkSync(path);
      removed += 1;
    }
  }
  return removed;
}

run("node_modules/typescript/bin/tsc", ["--noEmit"]);
run("node_modules/vite/bin/vite.js", ["build"]);

const outputDirectory = resolve("dist");
const removed = statSync(outputDirectory, { throwIfNoEntry: false })
  ? removeLocalDevVars(outputDirectory)
  : 0;
console.log(`Build local selesai; ${removed} archivo(s) .dev.vars retirado(s) de dist/.`);
