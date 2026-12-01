import { logger } from "@voxdo/config";
import { downloadFromS3, getDownloadUrl } from "@voxdo/storage";
import { z } from "zod";
import { handleCorsPreflight, withCors } from "~/lib/cors";

/**
 * OTA update metadata for the Capacitor mobile app (apps/mobile).
 *
 * `bun ota` in apps/mobile publishes a zip of the web bundle to storage at
 * `mobile-updates/<version>.zip` plus a `mobile-updates/latest.json`
 * manifest. This endpoint reads the manifest and returns it with a fresh
 * presigned download URL. The app compares `version` with its own and
 * downloads the zip through the Live Update plugin when it is newer.
 */

const BUNDLE_KEY_PREFIX = "mobile-updates";
const MANIFEST_KEY = `${BUNDLE_KEY_PREFIX}/latest.json`;

const manifestSchema = z.object({
  version: z.string(),
  checksum: z.string(),
  bytes: z.number(),
});

async function handleGet(request: Request) {
  const preflight = handleCorsPreflight(request);
  if (preflight) return preflight;

  let manifest: z.infer<typeof manifestSchema>;
  try {
    const raw = await downloadFromS3(MANIFEST_KEY);
    manifest = manifestSchema.parse(JSON.parse(raw.toString("utf8")));
  } catch (error) {
    logger.warn("mobile_update.no_manifest", {
      error: error instanceof Error ? error.message : String(error),
    });
    return withCors(
      request,
      Response.json({ error: "no_update_published" }, { status: 404 }),
    );
  }

  const downloadUrl = await getDownloadUrl(
    `${BUNDLE_KEY_PREFIX}/${manifest.version}.zip`,
  );

  return withCors(
    request,
    Response.json(
      { ...manifest, downloadUrl },
      { headers: { "cache-control": "no-store" } },
    ),
  );
}

export const GET = handleGet;
export const OPTIONS = handleCorsPreflightPassthrough;

function handleCorsPreflightPassthrough(request: Request) {
  return handleCorsPreflight(request) ?? new Response(null, { status: 204 });
}
