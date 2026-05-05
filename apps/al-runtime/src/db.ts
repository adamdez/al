import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import initSqlJs, { type BindParams, type Database, type SqlJsStatic } from "sql.js";
import type { RuntimeConfig } from "./config.js";

const require = createRequire(import.meta.url);

let sqlPromise: Promise<SqlJsStatic> | null = null;
let schemaSqlPromise: Promise<string> | null = null;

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

async function getSchemaSql(config: RuntimeConfig): Promise<string> {
  if (!schemaSqlPromise) {
    const schemaPath = path.join(config.alRoot, "schemas", "al.sql");
    schemaSqlPromise = fs.readFile(schemaPath, "utf8");
  }

  return schemaSqlPromise;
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
      db.exec(await getSchemaSql(config));
      applySchemaMigrations(db);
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

function tableHasColumn(db: Database, tableName: string, columnName: string): boolean {
  const rows = queryAll<{ name: string }>(db, `PRAGMA table_info(${tableName})`);
  return rows.some((row) => row.name === columnName);
}

function ensureColumnExists(
  db: Database,
  tableName: string,
  columnName: string,
  definition: string,
): void {
  if (tableHasColumn(db, tableName, columnName)) {
    return;
  }

  db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition};`);
}

function applySchemaMigrations(db: Database): void {
  ensureColumnExists(db, "runs", "review_required", "INTEGER NOT NULL DEFAULT 0");
  ensureColumnExists(db, "runs", "external_ref", "TEXT");
  ensureColumnExists(db, "decisions", "review_required", "INTEGER NOT NULL DEFAULT 0");
  ensureColumnExists(db, "tools", "last_verified_at", "TEXT");
  ensureColumnExists(
    db,
    "tools",
    "verification_staleness_days",
    "INTEGER NOT NULL DEFAULT 7",
  );
  ensureColumnExists(
    db,
    "tools",
    "last_verification_source",
    "TEXT NOT NULL DEFAULT 'system'",
  );
  ensureColumnExists(db, "tools", "last_verified_by", "TEXT");
  ensureColumnExists(
    db,
    "review_debts",
    "source_tool",
    "TEXT NOT NULL DEFAULT 'unknown'",
  );
  ensureColumnExists(
    db,
    "review_debts",
    "comparison_window",
    "TEXT",
  );
  ensureColumnExists(
    db,
    "review_debts",
    "risk_trust_compliance_notes",
    "TEXT",
  );
  ensureColumnExists(
    db,
    "review_debts",
    "metadata_complete",
    "INTEGER NOT NULL DEFAULT 1",
  );
  ensureColumnExists(db, "review_debts", "incomplete_reason", "TEXT");
  ensureColumnExists(
    db,
    "review_debts",
    "backfilled",
    "INTEGER NOT NULL DEFAULT 0",
  );
  ensureColumnExists(
    db,
    "lane_access_contracts",
    "verification_staleness_days",
    "INTEGER NOT NULL DEFAULT 7",
  );
  ensureColumnExists(
    db,
    "lane_access_contracts",
    "last_verification_source",
    "TEXT NOT NULL DEFAULT 'system'",
  );
  ensureColumnExists(db, "lane_access_contracts", "last_verified_by", "TEXT");
}

export async function initializeDatabase(config: RuntimeConfig): Promise<void> {
  await withDatabase(config, async () => {});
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
