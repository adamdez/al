import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import initSqlJs, { type BindParams, type Database, type SqlJsStatic } from "sql.js";
import type { RuntimeConfig } from "./config.js";

const require = createRequire(import.meta.url);

let sqlPromise: Promise<SqlJsStatic> | null = null;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireLock(lockPath: string): Promise<() => Promise<void>> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const handle = await fs.open(lockPath, "wx");

      return async () => {
        await handle.close();
        await fs.unlink(lockPath).catch(() => {});
      };
    } catch (error) {
      const isBusy =
        error instanceof Error &&
        "code" in error &&
        (error as NodeJS.ErrnoException).code === "EEXIST";

      if (!isBusy) {
        throw error;
      }

      await sleep(50);
    }
  }

  throw new Error(`Timed out waiting for database lock at ${lockPath}`);
}

async function getSql(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    const wasmPath = require.resolve("sql.js/dist/sql-wasm.wasm");
    const wasmDir = path.dirname(wasmPath);

    sqlPromise = initSqlJs({
      locateFile: (file) => path.join(wasmDir, file),
    });
  }

  return sqlPromise;
}

export async function withDatabase<T>(
  config: RuntimeConfig,
  callback: (db: Database) => Promise<T> | T,
): Promise<T> {
  const releaseLock = await acquireLock(`${config.dbPath}.lock`);
  const SQL = await getSql();

  try {
    const hasFile = await fs
      .access(config.dbPath)
      .then(() => true)
      .catch(() => false);

    const db = hasFile
      ? new SQL.Database(await fs.readFile(config.dbPath))
      : new SQL.Database();

    try {
      db.exec("PRAGMA foreign_keys = ON;");
      const result = await callback(db);
      const data = db.export();
      await fs.mkdir(path.dirname(config.dbPath), { recursive: true });
      await fs.writeFile(config.dbPath, Buffer.from(data));
      return result;
    } finally {
      db.close();
    }
  } finally {
    await releaseLock();
  }
}

export async function initializeDatabase(config: RuntimeConfig): Promise<void> {
  const schemaPath = path.join(config.alRoot, "schemas", "al.sql");
  const schemaSql = await fs.readFile(schemaPath, "utf8");

  await withDatabase(config, async (db) => {
    db.exec(schemaSql);
  });
}

export function queryAll<T>(
  db: Database,
  sql: string,
  params?: BindParams,
): T[] {
  const stmt = db.prepare(sql, params);
  const rows: T[] = [];

  try {
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
  } finally {
    stmt.free();
  }

  return rows;
}
