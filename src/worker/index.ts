import { Hono } from "hono";
import { citizenApi } from "@/worker/citizen";
import { officerApi } from "@/worker/officer";
import type { HyperdriveBinding } from "@/server/db/pool";
import type { VerifiedIdentity } from "@/security/supabase-jwt";

type WorkerEnv = {
  Bindings: {
    ASSETS: { fetch: (request: Request) => Promise<Response> };
    HYPERDRIVE: HyperdriveBinding;
    SUPABASE_URL: string;
    SUPABASE_ANON_KEY: string;
    SUPABASE_ALLOW_HS256_LOOKUP?: string;
    CITIZEN_DEBUG?: string;
  };
  Variables: { identity: VerifiedIdentity; accessToken: string };
};

export const app = new Hono<WorkerEnv>();

app.get("/api/health", (context) =>
  context.json({ service: "sysman-portal-foundation", status: "ok" }, 200, {
    "Cache-Control": "no-store",
  }),
);

app.get("/api/config", (context) => {
  const env = context.env;
  if (!env?.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    return context.json({ error: "local_stack_not_configured" }, 503);
  }
  return context.json({ supabase_url: env.SUPABASE_URL, supabase_anon_key: env.SUPABASE_ANON_KEY });
});

app.route("/api/v1/officer", officerApi);
app.route("/api/v1", citizenApi);

app.notFound((context) => context.json({ error: "not_found" }, 404));

export default app;
