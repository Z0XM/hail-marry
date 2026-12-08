import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { drizzle as drizzlePg, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { migrate as migratePg } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { env } from "@/lib/env";
import * as schema from "./schema";

export type DB = PostgresJsDatabase<typeof schema>;

const MIGRATIONS = path.join(process.cwd(), "drizzle");

type Holder = { db: DB; ready: Promise<void> };
const g = globalThis as unknown as { __tripDb?: Holder };

async function create(): Promise<Holder> {
  if (env.DATABASE_URL) {
    const client = postgres(env.DATABASE_URL, { max: 10 });
    const db = drizzlePg(client, { schema });
    return { db, ready: migratePg(db, { migrationsFolder: MIGRATIONS }) };
  }
  // Local development without Postgres: embedded PGlite (same SQL dialect).
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = path.join(process.cwd(), ".data", "pglite");
  mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzle(client, { schema });
  return {
    db: db as unknown as DB,
    ready: migrate(db, { migrationsFolder: MIGRATIONS }),
  };
}

let pending: Promise<Holder> | undefined;

/** Lazily connects and runs migrations once per process. */
export async function getDb(): Promise<DB> {
  if (!g.__tripDb) {
    pending ??= create()
      .then(async (h) => {
        await h.ready;
        g.__tripDb = h;
        return h;
      })
      .catch((err) => {
        pending = undefined; // allow a retry on the next request
        throw err;
      });
    await pending;
  }
  return g.__tripDb!.db;
}

export { schema };
