import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { LiveUpdate } from "@capawesome/capacitor-live-update";

import { API_URL } from "./api";

const PROBE_TIMEOUT_MS = 7000;

function errorText(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  return String(error);
}

function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      setTimeout(
        () => reject(new Error(`${label}: timeout ${PROBE_TIMEOUT_MS}ms`)),
        PROBE_TIMEOUT_MS,
      );
    }),
  ]);
}

async function probeWebViewFetch(url: string): Promise<string> {
  const originalFetch = (
    window as unknown as { CapacitorWebFetch?: typeof fetch }
  ).CapacitorWebFetch;
  const fetchImpl = originalFetch ?? window.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetchImpl.call(window, url, {
      signal: controller.signal,
      cache: "no-store",
    });
    return `webview fetch: HTTP ${response.status}`;
  } catch (error) {
    return `webview fetch: ${errorText(error)}`;
  } finally {
    clearTimeout(timer);
  }
}

async function probeNativeHttp(url: string): Promise<string> {
  try {
    const response = await withTimeout(
      CapacitorHttp.get({
        url,
        connectTimeout: PROBE_TIMEOUT_MS,
        readTimeout: PROBE_TIMEOUT_MS,
        responseType: "text",
      }),
      "native http",
    );
    return `native http: HTTP ${response.status}`;
  } catch (error) {
    return `native http: ${errorText(error)}`;
  }
}

/**
 * Collects enough runtime detail to explain why the WebView cannot reach the
 * API without needing adb/Chrome remote debugging. The output intentionally
 * avoids tokens and user data.
 */
export async function collectConnectionDiagnostics(
  cause: unknown,
): Promise<string[]> {
  const originalFetch = (
    window as unknown as { CapacitorWebFetch?: typeof fetch }
  ).CapacitorWebFetch;
  const fetchKind =
    originalFetch && window.fetch !== originalFetch ? "native" : "webview";
  const lines = [
    `app version: ${__APP_VERSION__}`,
    `api: ${API_URL || "(empty)"}`,
    `origin: ${window.location.origin}`,
    `platform: ${Capacitor.getPlatform()}`,
    `fetch transport: ${fetchKind}`,
    `session error: ${errorText(cause)}`,
  ];

  if (Capacitor.isNativePlatform()) {
    try {
      const [current, next, version] = await Promise.all([
        LiveUpdate.getCurrentBundle(),
        LiveUpdate.getNextBundle(),
        LiveUpdate.getVersionName(),
      ]);
      lines.push(
        `native version: ${version.versionName}`,
        `current bundle: ${current.bundleId ?? "embedded"}`,
        `next bundle: ${next.bundleId ?? "embedded"}`,
      );
    } catch (error) {
      lines.push(`live update info: ${errorText(error)}`);
    }
  }

  if (!API_URL) return lines;
  const url = `${API_URL}/api/auth/get-session`;
  const probes = await Promise.all([
    probeWebViewFetch(url),
    Capacitor.isNativePlatform()
      ? probeNativeHttp(url)
      : Promise.resolve("native http: unavailable on web"),
  ]);
  lines.push(...probes);
  return lines;
}
