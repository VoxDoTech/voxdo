import { del, get, issueSignedToken, presignUrl, put } from "@vercel/blob";
import { env, logger } from "@voxdo/config";

/**
 * Vercel Blob backend — same operations as s3.ts, selected when the
 * Blob env vars are present (see driver.ts). Keys are blob pathnames.
 *
 * Downloads use Vercel Signed URLs: `issueSignedToken` hits the Blob
 * control API, so the token is cached and reused across calls;
 * `presignUrl` itself is local HMAC-only.
 */
function access(): "private" | "public" {
  return env.BLOB_ACCESS === "public" ? "public" : "private";
}

export async function blobCreatePresignedUrl(key: string): Promise<string> {
  const token = await issueSignedToken({
    pathname: key,
    operations: ["put"],
    validUntil: Date.now() + 3600 * 1000,
  });
  const { presignedUrl } = await presignUrl(token, {
    operation: "put",
    pathname: key,
    access: access(),
    validUntil: Date.now() + 3600 * 1000,
  });
  return presignedUrl;
}

export async function blobUploadBuffer(
  key: string,
  body: Buffer | Uint8Array,
  contentType?: string,
  options?: { overwrite?: boolean },
): Promise<{ key: string; bucket: string; etag?: string }> {
  try {
    const blob = await put(key, Buffer.from(body), {
      access: access(),
      addRandomSuffix: false,
      contentType: contentType ?? "application/octet-stream",
      ...(options?.overwrite ? { allowOverwrite: true } : {}),
    });
    return { key: blob.pathname, bucket: "vercel-blob", etag: blob.etag };
  } catch (err) {
    const e = err as Error;
    logger.error("storage.blob_upload_failed", err, {
      key,
      error: e?.message ?? String(err),
    });
    throw new Error(
      `Failed to upload to Vercel Blob key '${key}': ${e?.message ?? String(err)}`,
    );
  }
}

type SigningToken = Awaited<ReturnType<typeof issueSignedToken>>;

let cachedToken: SigningToken | undefined;
let cachedTokenPromise: Promise<SigningToken> | undefined;

/**
 * Store-wide 'get' signing token, refreshed 5 minutes before expiry.
 * Concurrent callers share one control-API round-trip.
 */
function getSigningToken(): Promise<SigningToken> {
  if (cachedToken && cachedToken.validUntil - Date.now() > 5 * 60 * 1000) {
    return Promise.resolve(cachedToken);
  }
  if (!cachedTokenPromise) {
    cachedTokenPromise = issueSignedToken({
      operations: ["get"],
      validUntil: Date.now() + 3600 * 1000,
    }).then((token) => {
      cachedToken = token;
      cachedTokenPromise = undefined;
      return token;
    });
    cachedTokenPromise.catch(() => {
      cachedTokenPromise = undefined;
    });
  }
  return cachedTokenPromise;
}

/** Reset the cached signing token — tests only. */
export function resetSigningTokenCache(): void {
  cachedToken = undefined;
  cachedTokenPromise = undefined;
}

export async function blobGetDownloadUrl(key: string): Promise<string> {
  const token = await getSigningToken();
  const { presignedUrl } = await presignUrl(token, {
    operation: "get",
    pathname: key,
    access: access(),
    validUntil: Date.now() + 3600 * 1000,
  });
  return presignedUrl;
}

export async function blobDelete(key: string): Promise<void> {
  await del(key);
}

export async function blobDownload(key: string): Promise<Buffer> {
  const result = await get(key, { access: access() });
  if (!result?.stream) {
    throw new Error(`Blob '${key}' not found or empty`);
  }
  const chunks: Uint8Array[] = [];
  const reader = result.stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}
