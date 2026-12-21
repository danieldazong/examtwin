import { jest } from '@jest/globals';

/*
 * The phone's SQLite for tests (PROMPT 020.1): expo-sqlite's own JavaScript and Drizzle's expo driver
 * run unchanged, on a real file in WAL mode. Only the native module is replaced, by the SQLite built
 * into Node. It keeps the two habits of the native code that caused the Diagnostics failure, and that
 * sql.js hides (expo-sqlite ios/SQLiteModule.swift and NativeStatement.swift):
 *
 * - opening the same file again gives the SAME connection, unless useNewConnection is set;
 * - running a statement steps it once, and it stays open until it is read to the end.
 */

interface NodeStatement {
  iterate(...params: unknown[]): Iterator<unknown[]>;
  columns(): { readonly name: string }[];
  setReturnArrays(on: boolean): void;
}
interface NodeDatabase {
  exec(sql: string): void;
  prepare(sql: string): NodeStatement;
  close(): void;
}
// Typed by hand: Node's own types would also apply to the app's code.
const { DatabaseSync } = jest.requireActual<{
  DatabaseSync: new (path: string) => NodeDatabase;
}>('node:sqlite');
const { mkdtempSync, rmSync } = jest.requireActual<{
  mkdtempSync(prefix: string): string;
  rmSync(path: string, options: { recursive: boolean; force: boolean }): void;
}>('node:fs');
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>('node:os');

interface Connection {
  readonly path: string;
  readonly raw: NodeDatabase;
  users: number;
  open: boolean;
}

export function createPhoneSqlite() {
  const directory = mkdtempSync(`${tmpdir()}/examtwin-sqlite-`).replace(/\\/g, '/');
  const connections: Connection[] = [];

  class NativeStatement {
    statement: NodeStatement | null = null;
    private rows: Iterator<unknown[]> | null = null;

    private step(): unknown[] | null {
      const next = this.rows?.next();
      return next === undefined || next.done === true ? null : next.value;
    }
    runSync(_database: NativeDatabase, params: Readonly<Record<string, unknown>>) {
      const values = Object.keys(params)
        .sort((a, b) => Number(a) - Number(b))
        .map((key) => params[key]);
      this.rows = this.statement!.iterate(...values);
      return { lastInsertRowId: 0, changes: 0, firstRowValues: this.step() ?? [] };
    }
    stepSync() {
      return this.step();
    }
    getAllSync() {
      const all: unknown[][] = [];
      for (let row = this.step(); row !== null; row = this.step()) all.push(row);
      return all;
    }
    getColumnNamesSync() {
      return this.statement!.columns().map((column) => column.name);
    }
  }

  class NativeDatabase {
    readonly connection: Connection;

    constructor(path: string, options: { readonly useNewConnection?: boolean }) {
      const existing =
        options.useNewConnection === true
          ? undefined
          : connections.find((connection) => connection.path === path);
      if (existing === undefined) {
        this.connection = { path, raw: new DatabaseSync(path), users: 1, open: true };
        connections.push(this.connection);
      } else {
        existing.users += 1;
        this.connection = existing;
      }
    }
    initSync() {}
    execSync(sql: string) {
      this.connection.raw.exec(sql);
    }
    prepareSync(target: NativeStatement, sql: string) {
      const statement = this.connection.raw.prepare(sql);
      statement.setReturnArrays(true);
      target.statement = statement;
    }
    async closeAsync() {
      this.connection.users -= 1;
      if (this.connection.users > 0) return;
      this.connection.raw.close();
      this.connection.open = false;
      connections.splice(connections.indexOf(this.connection), 1);
    }
  }

  return {
    /** What expo-sqlite's JavaScript asks the native side for. */
    nativeModule: {
      defaultDatabaseDirectory: directory,
      ensureDatabasePathExistsSync: () => undefined,
      NativeDatabase,
      NativeStatement,
    },
    openConnections: () => connections.length,
    /** Runs SQL on a connection of its own, for test set-up. */
    exec(name: string, sql: string) {
      const raw = new DatabaseSync(`${directory}/${name}`);
      raw.exec(sql);
      raw.close();
    },
    removeFiles() {
      for (const connection of connections.splice(0)) connection.raw.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
