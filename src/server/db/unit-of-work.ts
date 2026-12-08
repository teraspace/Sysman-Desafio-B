import type { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
import { assertVerifiedIdentity, type VerifiedIdentity } from "@/security/supabase-jwt";

export interface TransactionContext {
  readonly query: <Row extends QueryResultRow = QueryResultRow>(
    sql: string,
    values?: unknown[],
  ) => Promise<QueryResult<Row>>;
}

export type ClientProvider = Pick<Pool, "connect">;

function transactionContext(client: PoolClient): TransactionContext {
  return Object.freeze({
    query: <Row extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []) =>
      client.query<Row>(sql, values),
  });
}

export class PostgresUnitOfWork {
  constructor(private readonly provider: ClientProvider) {}

  async runAsUser<Result>(
    identity: VerifiedIdentity,
    operation: (transaction: TransactionContext) => Promise<Result>,
  ): Promise<Result> {
    assertVerifiedIdentity(identity);
    const client = await this.provider.connect();
    let transactionOpen = false;
    let releaseError: Error | undefined;

    try {
      await client.query("BEGIN");
      transactionOpen = true;
      await client.query("SELECT set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(identity.claims),
      ]);
      await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [
        identity.subject,
      ]);
      await client.query("SET LOCAL ROLE authenticated");

      const result = await operation(transactionContext(client));
      await client.query("COMMIT");
      transactionOpen = false;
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
      client.release(releaseError);
    }
  }
}
