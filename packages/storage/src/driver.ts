export type StorageDriver = "s3" | "vercel-blob";

/**
 * Pure driver-selection logic, mirroring `@voxdo/db`'s selectDbDriver.
 *
 * - Explicit `STORAGE_DRIVER` always wins (`s3` | `vercel-blob`).
 * - Otherwise Vercel Blob credentials (`BLOB_READ_WRITE_TOKEN`, or OIDC via
 *   `VERCEL_OIDC_TOKEN` + `BLOB_STORE_ID`) mean the code is running against
 *   a Vercel deployment — use the Blob store.
 * - Everything else (local dev) uses S3, i.e. MinIO from docker-compose.
 */
export function selectStorageDriver(
  env: Record<string, string | undefined> = process.env,
): StorageDriver {
  const override = env.STORAGE_DRIVER;
  if (override === "s3" || override === "vercel-blob") return override;
  if (
    env.BLOB_READ_WRITE_TOKEN ||
    (env.VERCEL_OIDC_TOKEN && env.BLOB_STORE_ID)
  ) {
    return "vercel-blob";
  }
  return "s3";
}
