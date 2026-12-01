import { type NeonQueryFunction, neon } from "@neondatabase/serverless";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle as drizzleNeonHttp } from "drizzle-orm/neon-http";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

import type { Database } from "../client";
import { selectDbDriver } from "../driver";
import {
  appliedMigrationCount,
  explainMigrationError,
  migrationsFolder,
} from "../migrations";
import * as schema from "../schema";

/**
 * `bun db:migrate`: applies pending SQL from `packages/db/migrations`.
 *
 * Replaces `drizzle-kit migrate`, which hides the database error behind a
 * spinner and exit code 1. Follows the app's driver choice (`selectDbDriver`):
 * - Neon: stateless SQL-over-HTTP. Each migration (plus its bookkeeping row)
 *   runs as one batch transaction in a single HTTPS request — atomic, and
 *   immune to the persistent-connection resets that break the WebSocket/TCP
 *   drivers on some networks. Long migrations are the one case where the
 *   single-request batch does not fit, but schema DDL is small;
 * - everything else: node-postgres over TCP, on the direct port.
 *
 * Plain console output and `process.env` on purpose: this is a CLI for
 * humans, and `@voxdo/config` is consumed from `dist/`, which would force a
 * build before the first migration on a fresh clone.
 */
/**
 * A dropped connection also rejects the running query, and that rejection is
 * what `main` reports. Without listeners, the same failure is re-emitted as an
 * unhandled `error` event (on the pool or a checked-out client) and dumps a
 * stack trace over the readable message.
 */
function silenceConnectionErrors(pool: Pool) {
  const ignore = () => {};
  pool.on("error", ignore);
  pool.on("connect", (client: { on(event: "error", fn: () => void): void }) =>
    client.on("error", ignore),
  );
}

type NeonSql = NeonQueryFunction<false, false>;

/**
 * Applies pending migrations over Neon's SQL-over-HTTP API. Mirrors the
 * drizzle migrator's bookkeeping, but each migration is one `transaction()`
 * call: all statements and the bookkeeping insert travel in a single HTTPS
 * request, executed atomically server-side.
 */
async function migrateNeonHttp(sql: NeonSql) {
  await sql`CREATE SCHEMA IF NOT EXISTS "drizzle"`;
  await sql`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `;

  const rows = (await sql`
    select created_at from "drizzle"."__drizzle_migrations"
    order by created_at desc limit 1
  `) as { created_at: string }[];
  const [last] = rows;

  for (const migration of readMigrationFiles({ migrationsFolder })) {
    if (last && Number(last.created_at) >= migration.folderMillis) continue;
    await sql.transaction([
      ...migration.sql.map((statement) => sql.query(statement)),
      sql.query(
        `insert into "drizzle"."__drizzle_migrations" ("hash", "created_at")
         values ($1, $2)`,
        [migration.hash, migration.folderMillis],
      ),
    ]);
  }
}

function connect(url: string) {
  // pg waits forever by default; fail fast with a readable error.
  const connectionTimeoutMillis = 15_000;
  const options = { schema, casing: "snake_case" } as const;

  if (selectDbDriver(url) === "neon-http") {
    const sql = neon(url);
    const db = drizzleNeonHttp(sql, options);
    return {
      db: db as Database,
      migrate: () => migrateNeonHttp(sql),
      // Stateless HTTPS: no connection to close.
      close: async () => {},
    };
  }

  const pool = new Pool({
    connectionString: url.replace(":6543", ":5432"),
    connectionTimeoutMillis,
  });
  silenceConnectionErrors(pool);
  const db = drizzlePg({ client: pool, ...options });
  return {
    db: db as Database,
    migrate: () => migratePg(db, { migrationsFolder }),
    close: () => pool.end(),
  };
}

async function main() {
  const url = process.env.POSTGRES_URL;
  if (!url) {
    console.error("✗ POSTGRES_URL is not set (root .env).");
    return 1;
  }

  const { db, migrate, close } = connect(url);

  try {
    const before = await appliedMigrationCount(db);
    await migrate();
    const applied = (await appliedMigrationCount(db)) - before;

    console.log(
      applied > 0
        ? `✓ Applied ${applied} migration(s).`
        : "✓ Database is up to date.",
    );
    return 0;
  } catch (error) {
    const { message, hint } = explainMigrationError(error);
    console.error(`✗ Migration failed: ${message}`);
    if (hint) console.error(`\n${hint}`);
    return 1;
  } finally {
    await close();
  }
}

process.exit(await main());
