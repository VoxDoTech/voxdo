import { describe, expect, test } from "bun:test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

describe("database client module", () => {
  test("can be imported without POSTGRES_URL", async () => {
    const env = { ...process.env };
    delete env.POSTGRES_URL;

    const proc = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        "-e",
        "await import('./src/index.ts')",
      ],
      {
        cwd: packageRoot,
        env,
        stdout: "pipe",
        stderr: "pipe",
      },
    );

    const [exitCode, stderr] = await Promise.all([
      proc.exited,
      new Response(proc.stderr).text(),
    ]);

    expect(stderr).toBe("");
    expect(exitCode).toBe(0);
  });
});
