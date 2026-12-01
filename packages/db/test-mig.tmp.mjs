import { readFileSync } from "node:fs";
import { Pool } from "pg";

const env = readFileSync("C:/Projects/voxdo/.env", "utf8");
const url = env.match(/^POSTGRES_URL="?([^"\n]+)"?/m)[1];

const pool = new Pool({
  connectionString: url,
  connectionTimeoutMillis: 15000,
});
pool.on("error", () => {});
const client = await pool.connect();
console.log("connected");
const files = [
  "migrations/0000_cute_kid_colt.sql",
  "migrations/0001_brave_the_hood.sql",
];
const t0 = Date.now();
try {
  await client.query("begin");
  let n = 0;
  for (const f of files) {
    const stmts = readFileSync(f, "utf8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const s of stmts) {
      await client.query(s);
      n++;
      process.stdout.write(`${n} `);
    }
  }
  await client.query("rollback");
  console.log(
    "\nALL",
    n,
    "statements OK in",
    Date.now() - t0,
    "ms (rolled back)",
  );
} catch (e) {
  console.log("\nFAIL after", Date.now() - t0, "ms:", e.message);
  await client.query("rollback").catch(() => {});
}
client.release();
await pool.end().catch(() => {});
process.exit(0);
