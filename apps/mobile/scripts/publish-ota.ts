import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { zipSync } from "fflate";
import { bumpVersion, currentVersion } from "./version";

/**
 * Publishes an over-the-air update for the Android app.
 *
 * Builds the web bundle, zips `dist/` and uploads it to storage (S3/MinIO
 * locally, Vercel Blob on Vercel — same driver as the rest of the app) at
 * `mobile-updates/<version>.zip`, then writes the `latest.json` manifest.
 * The running app polls `/api/mobile-update/latest` on the server, downloads
 * the zip through the Live Update plugin and applies it on the spot or on
 * the next cold start — no APK reinstall needed.
 *
 * Only web changes ship this way. Native changes (plugins, permissions,
 * capacitor.config) still require a new APK via `bun apk`.
 *
 * Usage: bun ota [--no-bump]
 */

const root = join(import.meta.dir, "..");

async function run(cmd: string[], cwd = root) {
  console.log(`\n> ${cmd.join(" ")}`);
  const proc = Bun.spawn(cmd, {
    cwd,
    stdout: "inherit",
    stderr: "inherit",
  });
  if ((await proc.exited) !== 0) {
    console.error(`Command failed: ${cmd.join(" ")}`);
    process.exit(1);
  }
}

if (!process.argv.includes("--no-bump")) {
  bumpVersion();
}
const version = currentVersion();

await run(["bun", "run", "build"]);

// Zip dist/ with forward-slash paths and index.html at the zip root —
// the layout the Live Update plugin expects.
function collectFiles(dir: string, base: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      for (const [key, data] of collectFiles(full, base)) files.set(key, data);
    } else {
      const key = relative(base, full).split(sep).join("/");
      files.set(key, new Uint8Array(readFileSync(full)));
    }
  }
  return files;
}

const distDir = join(root, "dist");
const files = collectFiles(distDir, distDir);
if (!files.has("index.html")) {
  console.error("dist/index.html is missing — did the build fail?");
  process.exit(1);
}
const zipped = zipSync(Object.fromEntries(files), { level: 9 });
const checksum = createHash("sha256").update(zipped).digest("hex");
console.log(
  `Bundled ${files.size} files, ${zipped.length} bytes, sha256 ${checksum}`,
);

// @voxdo/storage compiles to dist/ — make sure it is built before importing.
await run(
  ["bun", "turbo", "build", "-F", "@voxdo/storage"],
  join(root, "../.."),
);

const { uploadBufferToS3 } = await import("@voxdo/storage");

const zipKey = `mobile-updates/${version}.zip`;
await uploadBufferToS3(zipKey, Buffer.from(zipped), "application/zip");
console.log(`Uploaded ${zipKey}`);

const manifest = JSON.stringify({ version, checksum, bytes: zipped.length });
await uploadBufferToS3(
  "mobile-updates/latest.json",
  Buffer.from(manifest, "utf8"),
  "application/json",
  { overwrite: true },
);
console.log(`\nOTA update ${version} published.`);
console.log(
  "Apps download it on next start. Native changes still need `bun apk`.",
);
