import {
  blobCreatePresignedUrl,
  blobDelete,
  blobDownload,
  blobGetDownloadUrl,
  blobUploadBuffer,
} from "./blob";
import { selectStorageDriver } from "./driver";
import {
  generateS3Key,
  createPresignedUrl as s3CreatePresignedUrl,
  deleteFromS3 as s3Delete,
  downloadFromS3 as s3Download,
  getDownloadUrl as s3GetDownloadUrl,
  uploadBufferToS3 as s3UploadBuffer,
} from "./s3";

/**
 * Storage facade. Keeps the historical S3-flavored names so callers don't
 * care which backend is active: Vercel Blob on Vercel deployments, S3/MinIO
 * everywhere else (see driver.ts).
 */

function driver() {
  return selectStorageDriver();
}

export { resetSigningTokenCache } from "./blob";
export { selectStorageDriver } from "./driver";
export { generateS3Key };

export async function createPresignedUrl(key: string): Promise<string> {
  return driver() === "vercel-blob"
    ? blobCreatePresignedUrl(key)
    : s3CreatePresignedUrl(key);
}

export async function uploadBufferToS3(
  key: string,
  body: Buffer | Uint8Array,
  contentType?: string,
  options?: { overwrite?: boolean },
): Promise<{ key: string; bucket: string; etag?: string }> {
  return driver() === "vercel-blob"
    ? blobUploadBuffer(key, body, contentType, options)
    : s3UploadBuffer(key, body, contentType);
}

export async function getDownloadUrl(key: string): Promise<string> {
  return driver() === "vercel-blob"
    ? blobGetDownloadUrl(key)
    : s3GetDownloadUrl(key);
}

/** Deletes an object — used when a note (or an orphaned upload) is removed. */
export async function deleteFromS3(key: string): Promise<void> {
  return driver() === "vercel-blob" ? blobDelete(key) : s3Delete(key);
}

/** Downloads an object into memory — used by background jobs. */
export async function downloadFromS3(key: string): Promise<Buffer> {
  return driver() === "vercel-blob" ? blobDownload(key) : s3Download(key);
}
