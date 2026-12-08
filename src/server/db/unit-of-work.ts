import type { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
import { assertVerifiedIdentity, type VerifiedIdentity } from "@/security/supabase-jwt";

export interface TransactionContext {
  readonly query: <Row extends QueryResultRow = QueryResultRow>(
    sql: string,
    values?: unknown[],
  ) => Promise<QueryResult<Row>>;
}

export interface TransactionClient {
  query: <Row extends QueryResultRow = QueryResultRow>(
    sql: string,
    values?: unknown[],
  ) => Promise<QueryResult<Row>>;
  release?: (error?: Error) => void | Promise<void>;
  end?: () => Promise<void>;
}

export type ClientProvider = Pick<Pool, "connect"> | { connect: () => Promise<TransactionClient> };

function transactionContext(client: PoolClient): TransactionContext {
  return Object.freeze({
    query: <Row extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []) =>
      client.query<Row>(sql, values),
  });
}

export class PostgresUnitOfWork {
  constructor(
    private readonly provider: ClientProvider,
    private readonly observe?: (stage: string) => void,
  ) {}

  async runAsUser<Result>(
    identity: VerifiedIdentity,
    operation: (transaction: TransactionContext) => Promise<Result>,
  ): Promise<Result> {
    assertVerifiedIdentity(identity);
    this.observe?.("connect_start");
    const client = (await this.provider.connect()) as PoolClient & TransactionClient;
    this.observe?.("connect_complete");
    let transactionOpen = false;
    let releaseError: Error | undefined;

    try {
      await client.query("BEGIN");
      transactionOpen = true;
      this.observe?.("begin_complete");
      await client.query("SELECT set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(identity.claims),
      ]);
      await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [
        identity.subject,
      ]);
      await client.query("SET LOCAL ROLE authenticated");
      this.observe?.("role_set");

      this.observe?.("operation_start");
      const result = await operation(transactionContext(client));
      this.observe?.("operation_complete");
      await client.query("COMMIT");
      transactionOpen = false;
      this.observe?.("commit_complete");
      return result;
    } catch (error) {
      if (transactionOpen) {
        this.observe?.("rollback_start");
        try {
          await client.query("ROLLBACK");
          this.observe?.("rollback_complete");
        } catch (rollbackError) {
          releaseError =
            rollbackError instanceof Error ? rollbackError : new Error("rollback_failed");
        }
      }
      throw error;
    } finally {
      if (client.release) {
        await client.release(releaseError);
      } else if (client.end) {
        try {
          await client.end();
        } catch {
          // Preserve the transaction result; request-scoped Worker clients are disposable.
        }
      }
    }
  }

  async runAsIntegration<Result>(
    operation: (transaction: TransactionContext) => Promise<Result>,
  ): Promise<Result> {
    this.observe?.("integration_connect_start");
    const client = (await this.provider.connect()) as PoolClient & TransactionClient;
    this.observe?.("integration_connect_complete");
    let transactionOpen = false;
    let releaseError: Error | undefined;

    try {
      await client.query("BEGIN");
      transactionOpen = true;
      await client.query("SET LOCAL ROLE integration_runtime");
      this.observe?.("integration_role_set");
      const result = await operation(transactionContext(client));
      await client.query("COMMIT");
      transactionOpen = false;
      this.observe?.("integration_commit_complete");
      return result;
    } catch (error) {
      if (transactionOpen) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          releaseError =
            rollbackError instanceof Error ? rollbackError : new Error("rollback_failed");
        }
      }
      throw error;
    } finally {
      if (client.release) {
        await client.release(releaseError);
      } else if (client.end) {
        try {
          await client.end();
        } catch {
          // Preserve the transaction result; request-scoped Worker clients are disposable.
        }
      }
    }
  }
}
