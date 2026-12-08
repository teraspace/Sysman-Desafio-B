import { useEffect, useState } from "react";
import { Button } from "@/client/components/ui/button";

type Health = { service: string; status: "ok" };

export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/health", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Health check respondió ${response.status}`);
        return (await response.json()) as Health;
      })
      .then(setHealth)
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "No se pudo verificar el Worker");
      });
  }, []);

  return (
    <main className="min-h-screen bg-background px-6 py-16 text-foreground">
      <section className="mx-auto flex max-w-3xl flex-col gap-6 rounded-xl border bg-card p-8 shadow-sm">
        <div className="space-y-2">
          <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
            Desafío B · MISSION_02
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">Fundación del portal</h1>
          <p className="max-w-2xl text-muted-foreground">
            Capa técnica aislada para el prototipo municipal. Los recorridos de ciudadano y
            funcionario todavía no forman parte de esta misión.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={() => window.location.reload()}>
            Volver a comprobar
          </Button>
          <p aria-live="polite" className="text-sm">
            {health ? `Worker ${health.status}` : (error ?? "Comprobando Worker…")}
          </p>
        </div>
      </section>
    </main>
  );
}
