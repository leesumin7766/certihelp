/**
 * Kysely dialect over @libsql/client, used by Better Auth.
 *
 * Why not @libsql/kysely-libsql: its latest release (0.4.x) depends on @libsql/client 0.8, while this repo uses 0.18.
 *
 * Design:
 * - Every acquireConnection() returns a new, lightweight LibsqlConnection around the shared Client. Statements
 *   outside a transaction go through client.execute(). Kysely serializes them against an open transaction (see below).
 * - A transaction is a libSQL Transaction (client.transaction('write')) owned by its connection. While it is open,
 *   that connection's statements run through the transaction object. This matters for remote (libsql://, https://)
 *   databases: there each execute() call runs on its own stream, so a plain `BEGIN` sent with execute() would not
 *   apply to the statements that follow it.
 * - Local files need one statement at a time. The libSQL local client runs execute() synchronously, so a write from
 *   another connection that meets the write lock blocks the event loop until busy_timeout expires, and the open
 *   transaction (which needs the event loop to finish) cannot progress. Kysely's SqliteAdapter reports
 *   supportsMultipleConnections = false, so RuntimeDriver holds a ConnectionMutex for the whole transaction. Every
 *   other query on the same Kysely instance waits for it. Do not replace SqliteAdapter with an adapter that reports
 *   true. The busy timeout must be set on the client (createClient `timeout`), because the client opens several
 *   native connections and a PRAGMA only reaches one of them.
 *
 * Limitation: `PRAGMA foreign_keys = ON` is per connection. openAuthClient sets it on the shared client, which
 * covers local file databases. Remote streams may not keep it, so ON DELETE CASCADE on remote DBs is not guaranteed
 * for Better Auth's own deletes. Keep this file free of relative imports so it can also be loaded by scripts.
 */
import { type Client, type InValue, type Transaction } from '@libsql/client';
import {
  CompiledQuery,
  type DatabaseConnection,
  type Dialect,
  type Driver,
  type Kysely,
  type QueryResult,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
} from 'kysely';

/** Opens (or returns) the client to use. Called once per driver, when Kysely first needs a connection. */
export type LibsqlClientFactory = () => Promise<Client>;

class LibsqlConnection implements DatabaseConnection {
  readonly #client: Client;
  #tx: Transaction | undefined;

  constructor(client: Client) {
    this.#client = client;
  }

  async executeQuery<R>(compiled: CompiledQuery): Promise<QueryResult<R>> {
    const runner = this.#tx ?? this.#client;
    const result = await runner.execute({ sql: compiled.sql, args: compiled.parameters as InValue[] });
    const rows = result.rows.map((row) =>
      Object.fromEntries(result.columns.map((column, i) => [column, row[i]])),
    ) as R[];
    return {
      rows,
      insertId: result.lastInsertRowid === undefined ? undefined : BigInt(result.lastInsertRowid),
      numAffectedRows: BigInt(result.rowsAffected),
    };
  }

  async *streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> {
    throw new Error('Streaming queries are not supported by the libSQL dialect.');
  }

  async begin(): Promise<void> {
    if (this.#tx) throw new Error('A transaction is already open on this connection.');
    this.#tx = await this.#client.transaction('write');
  }

  async commit(): Promise<void> {
    const tx = this.#takeTx();
    try {
      await tx.commit();
    } finally {
      tx.close();
    }
  }

  async rollback(): Promise<void> {
    const tx = this.#takeTx();
    try {
      await tx.rollback();
    } catch {
      // A failed commit may already have ended the transaction; the original error is what matters.
    } finally {
      tx.close();
    }
  }

  #takeTx(): Transaction {
    const tx = this.#tx;
    this.#tx = undefined; // cleared first, so a failing commit or rollback never leaves the connection stuck
    if (!tx) throw new Error('No transaction is open on this connection.');
    return tx;
  }
}

function asLibsqlConnection(connection: DatabaseConnection): LibsqlConnection {
  if (!(connection instanceof LibsqlConnection)) throw new Error('Unexpected connection type for the libSQL dialect.');
  return connection;
}

class LibsqlDriver implements Driver {
  readonly #openClient: LibsqlClientFactory;
  #client: Client | undefined;

  constructor(openClient: LibsqlClientFactory) {
    this.#openClient = openClient;
  }

  async init(): Promise<void> {
    this.#client = await this.#openClient();
  }

  async acquireConnection(): Promise<DatabaseConnection> {
    if (!this.#client) throw new Error('libSQL driver used before init');
    return new LibsqlConnection(this.#client);
  }

  async beginTransaction(connection: DatabaseConnection): Promise<void> {
    await asLibsqlConnection(connection).begin();
  }

  async commitTransaction(connection: DatabaseConnection): Promise<void> {
    await asLibsqlConnection(connection).commit();
  }

  async rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    await asLibsqlConnection(connection).rollback();
  }

  // Savepoints run through the connection, so they use the open transaction object.
  async savepoint(connection: DatabaseConnection, name: string): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw(`savepoint ${name}`));
  }

  async rollbackToSavepoint(connection: DatabaseConnection, name: string): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw(`rollback to savepoint ${name}`));
  }

  async releaseSavepoint(connection: DatabaseConnection, name: string): Promise<void> {
    await connection.executeQuery(CompiledQuery.raw(`release savepoint ${name}`));
  }

  async releaseConnection(): Promise<void> {
    // Kysely always commits or rolls back before releasing, so there is nothing to return.
  }

  async destroy(): Promise<void> {
    this.#client?.close();
    this.#client = undefined;
  }
}

export class LibsqlDialect implements Dialect {
  readonly #openClient: LibsqlClientFactory;

  constructor(openClient: LibsqlClientFactory) {
    this.#openClient = openClient;
  }

  createDriver(): Driver {
    return new LibsqlDriver(this.#openClient);
  }

  createQueryCompiler(): SqliteQueryCompiler {
    return new SqliteQueryCompiler();
  }

  createAdapter(): SqliteAdapter {
    return new SqliteAdapter();
  }

  createIntrospector(db: Kysely<unknown>): SqliteIntrospector {
    return new SqliteIntrospector(db);
  }
}
