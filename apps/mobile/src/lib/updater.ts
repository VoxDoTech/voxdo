import { Capacitor } from "@capacitor/core";
import { LiveUpdate } from "@capawesome/capacitor-live-update";

import { API_URL } from "./api";

/**
 * Over-the-air updates of the web bundle.
 *
 * On startup the app asks the server for the latest published bundle
 * (`bun ota` in apps/mobile). If it is newer than the running one, it is
 * downloaded in the background and staged: it applies automatically on the
 * next cold start, or immediately when the user taps the update banner
 * (which calls `applyUpdate()`).
 *
 * `ready()` has to be called once the app is up — otherwise the plugin's
 * rollback protection (readyTimeout in capacitor.config.ts) reverts to the
 * bundled version, assuming the update broke the app.
 */

interface UpdateManifest {
  version: string;
  checksum: string;
  bytes: number;
  downloadUrl: string;
}

function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

/** Numeric semver-ish compare: 1 if a > b, -1 if a < b, 0 if equal. */
function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((part) => Number(part) || 0);
  const pb = b.split(".").map((part) => Number(part) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

/** Tell the plugin the app started fine — call once on startup. */
export async function markAppReady(): Promise<void> {
  if (!isNative()) return;
  try {
    await LiveUpdate.ready();
  } catch (error) {
    console.warn("LiveUpdate.ready() failed", error);
  }
}

/**
 * Live Update keeps the selected web bundle across APK updates. When the
 * user installs a newer binary manually, an older OTA bundle can therefore
 * keep running forever. Reset those outdated bundles; newer/equal OTA
 * bundles remain valid.
 *
 * Returns true when a reset was triggered and the web view is reloading.
 */
export async function resetOutdatedBundle(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const [current, version] = await Promise.all([
      LiveUpdate.getCurrentBundle(),
      LiveUpdate.getVersionName(),
    ]);
    if (
      !current.bundleId ||
      compareVersions(current.bundleId, version.versionName) >= 0
    ) {
      return false;
    }
    console.warn("Resetting outdated live update bundle", {
      bundleId: current.bundleId,
      versionName: version.versionName,
    });
    await LiveUpdate.reset();
    await LiveUpdate.reload();
    return true;
  } catch (error) {
    console.warn("LiveUpdate compatibility check failed", error);
    return false;
  }
}

/**
 * Checks for a newer bundle, downloads and stages it.
 * Returns the staged version, or null when up to date / unavailable.
 */
export async function checkForUpdate(): Promise<string | null> {
  if (!isNative() || !API_URL) return null;
  try {
    const response = await fetch(`${API_URL}/api/mobile-update/latest`);
    if (!response.ok) return null;
    const manifest = (await response.json()) as UpdateManifest;
    if (compareVersions(manifest.version, __APP_VERSION__) <= 0) return null;

    try {
      await LiveUpdate.downloadBundle({
        url: manifest.downloadUrl,
        bundleId: manifest.version,
        checksum: manifest.checksum,
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "BUNDLE_ALREADY_EXISTS") {
        // Downloaded in a previous session but not running now, so either
        // it is already staged (applies on its own) or the plugin rolled
        // it back as broken — re-staging it would cause a rollback loop.
        return null;
      }
      throw error;
    }
    await LiveUpdate.setNextBundle({ bundleId: manifest.version });
    return manifest.version;
  } catch (error) {
    console.warn("Update check failed", error);
    return null;
  }
}

/** Applies the staged bundle immediately by reloading the web view. */
export async function applyUpdate(): Promise<void> {
  if (!isNative()) return;
  await LiveUpdate.reload();
}
