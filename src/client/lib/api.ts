import type { SupabaseClient } from "@supabase/supabase-js";

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function apiRequest<Result>(
  supabase: SupabaseClient,
  path: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Result> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token)
    throw new ApiFailure(401, "unauthorized", "Tu sesión terminó. Inicia sesión de nuevo.");

  const response = await fetch(`/api/v1${path}`, {
    method: options.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...options.headers,
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  if (response.status === 204) return undefined as Result;
  const payload = (await response.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
  };
  if (!response.ok) {
    throw new ApiFailure(
      response.status,
      payload.error ?? "request_failed",
      payload.message ?? "No se pudo completar la operación.",
    );
  }
  return payload as Result;
}
