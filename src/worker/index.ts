import { Hono } from "hono";
import { Client } from "pg";
import { citizenApi } from "@/worker/citizen";
import { officerApi } from "@/worker/officer";
import { PostgresUnitOfWork } from "@/server/db/unit-of-work";
import {
  PaymentWebhookError,
  processSignedPaymentWebhook,
  readLimitedBody,
} from "@/server/integrations/payment-webhook";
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
    PAYMENT_WEBHOOK_SECRET?: string;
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

app.post("/api/v1/webhooks/payments/:provider", async (context) => {
  if (!context.req.header("content-type")?.toLowerCase().startsWith("application/json")) {
    return context.json({ error: "unsupported_media_type" }, 415);
  }
  const secret = context.env.PAYMENT_WEBHOOK_SECRET ?? "";
  let rawBody: Uint8Array;
  try {
    rawBody = await readLimitedBody(context.req.raw);
  } catch (error) {
    if (error instanceof PaymentWebhookError) {
      return context.json({ error: error.code }, error.status);
    }
    return context.json({ error: "invalid_request" }, 400);
  }

  try {
    const provider = context.req.param("provider");
    const result = await processSignedPaymentWebhook({
      provider,
      rawBody,
      signature: context.req.header("x-provider-signature"),
      signedTimestamp: context.req.header("x-provider-timestamp"),
      secret,
      uow: new PostgresUnitOfWork({
        async connect() {
          const client = new Client({ connectionString: context.env.HYPERDRIVE.connectionString });
          await client.connect();
          return client;
        },
      }),
    });
    return context.json(
      {
        outcome: result.outcome,
        classification: result.classification,
        event_id: result.event_id,
      },
      200,
      { "Cache-Control": "no-store" },
    );
  } catch (error) {
    if (error instanceof PaymentWebhookError) {
      return context.json({ error: error.code }, error.status);
    }
    const permissionTarget =
      error instanceof Error
        ? error.message.match(/permission denied for (?:table|sequence|schema) ([a-z0-9_.]+)/i)?.[1]
        : undefined;
    console.error(
      JSON.stringify({
        event: "payment_webhook_processing_error",
        route: context.req.path,
        code:
          error && typeof error === "object" && "code" in error
            ? String(error.code).slice(0, 32)
            : "internal_error",
        table:
          error && typeof error === "object" && "table" in error && typeof error.table === "string"
            ? error.table.slice(0, 64)
            : undefined,
        constraint:
          error &&
          typeof error === "object" &&
          "constraint" in error &&
          typeof error.constraint === "string"
            ? error.constraint.slice(0, 64)
            : undefined,
        permission_target: permissionTarget,
      }),
    );
    return context.json({ error: "payment_processing_failed" }, 500);
  }
});

app.route("/api/v1/officer", officerApi);
app.route("/api/v1", citizenApi);

app.notFound((context) => context.json({ error: "not_found" }, 404));

export default app;
