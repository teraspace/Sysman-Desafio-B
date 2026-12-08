import { Pool } from "pg";

export type HyperdriveBinding = { connectionString: string };

export function createPostgresPool(connectionString: string, max = 1): Pool {
  return new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 1_000,
    connectionTimeoutMillis: 3_000,
    allowExitOnIdle: true,
  });
}

export function createHyperdrivePool(binding: HyperdriveBinding): Pool {
  return createPostgresPool(binding.connectionString, 1);
}
