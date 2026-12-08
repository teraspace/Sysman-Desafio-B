import { Hono } from "hono";

type WorkerEnv = {
  Bindings: {
    ASSETS: { fetch: (request: Request) => Promise<Response> };
  };
};

export const app = new Hono<WorkerEnv>();

app.get("/api/health", (context) =>
  context.json({ service: "sysman-portal-foundation", status: "ok" }, 200, {
    "Cache-Control": "no-store",
  }),
);

app.notFound((context) => context.json({ error: "not_found" }, 404));

export default app;
