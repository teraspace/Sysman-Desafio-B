import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const port = 4179;
const child = spawn("npm", ["run", "dev", "--", "--port", String(port), "--strictPort"], {
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, NODE_ENV: "development" },
});
let recentOutput = "";
for (const stream of [child.stdout, child.stderr]) {
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    recentOutput = `${recentOutput}${chunk}`.slice(-4_000);
  });
}

try {
  let response;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) throw new Error("Vite/Worker ended before health check.");
    try {
      response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.ok) break;
    } catch {
      await sleep(500);
    }
  }
  if (!response?.ok) throw new Error("Health endpoint did not become ready within 30 seconds.");
  const body = await response.json();
  if (body.status !== "ok" || body.service !== "sysman-portal-foundation") {
    throw new Error("Worker returned an unexpected health payload.");
  }
  console.log(
    "FOUNDATION-03 passed: local Vite/Cloudflare Worker + Hono health endpoint responded.",
  );
} catch (error) {
  const safeOutput = recentOutput.replace(
    /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
    "[REDACTED_JWT]",
  );
  console.error(`${error instanceof Error ? error.message : "Worker smoke failed"}\n${safeOutput}`);
  process.exitCode = 1;
} finally {
  child.kill("SIGTERM");
  await Promise.race([new Promise((resolve) => child.once("exit", resolve)), sleep(5_000)]);
  if (child.exitCode === null) child.kill("SIGKILL");
}
