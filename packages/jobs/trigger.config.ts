import { defineConfig } from "@trigger.dev/sdk";

/**
 * Trigger.dev project config — used by the `trigger` CLI (`bun jobs:dev`,
 * `bun run --cwd packages/jobs deploy`), never bundled into the app.
 *
 * `project` is the project ref from https://cloud.trigger.dev → your project
 * → Settings (starts with `proj_`). It is read from TRIGGER_PROJECT_REF in
 * the root `.env` so the ref doesn't have to be committed.
 * @see https://trigger.dev/docs/config/config-file
 */
export default defineConfig({
  project: process.env.TRIGGER_PROJECT_REF ?? "proj_replace_me",
  dirs: ["./src/workflows"],
  // Upper bound for a single run; tasks can override it individually.
  maxDuration: 900,
  retries: {
    enabledInDev: true,
    default: {
      maxAttempts: 3,
      minTimeoutInMs: 1000,
      maxTimeoutInMs: 30_000,
      factor: 2,
    },
  },
});
