import { describe, expect, test } from "bun:test";

import { selectStorageDriver } from "./driver";

describe("selectStorageDriver", () => {
  test("defaults to s3 without blob credentials", () => {
    expect(selectStorageDriver({})).toBe("s3");
  });

  test("picks vercel-blob with a read-write token", () => {
    expect(
      selectStorageDriver({ BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_x" }),
    ).toBe("vercel-blob");
  });

  test("picks vercel-blob with OIDC credentials", () => {
    expect(
      selectStorageDriver({
        VERCEL_OIDC_TOKEN: "oidc",
        BLOB_STORE_ID: "store_123",
      }),
    ).toBe("vercel-blob");
  });

  test("explicit override wins", () => {
    expect(
      selectStorageDriver({
        STORAGE_DRIVER: "s3",
        BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_x",
      }),
    ).toBe("s3");
    expect(selectStorageDriver({ STORAGE_DRIVER: "vercel-blob" })).toBe(
      "vercel-blob",
    );
  });
});
