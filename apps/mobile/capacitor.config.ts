import type { CapacitorConfig } from "@capacitor/cli";

// Cleartext HTTP is only for local development (dev machine / emulator).
// Enable it explicitly for dev builds, e.g.:
//   CAPACITOR_CLEAR_TEXT=1 bun cap:sync
// Release builds must stay on https — the API bearer token would otherwise
// be exposed to network observers.
const cleartext = process.env.CAPACITOR_CLEAR_TEXT === "1";

const config: CapacitorConfig = {
  appId: "com.voxdo.app",
  appName: "VoxDo",
  webDir: "dist",
  server: {
    // The WebView origin; CORS on the API allow-lists https://localhost.
    androidScheme: "https",
    cleartext,
  },
  android: {
    allowMixedContent: cleartext,
  },
  plugins: {
    CapacitorHttp: {
      // Route fetch/XHR through Android's native network stack instead of the
      // WebView/Chromium one, which can keep stale connections across VPN
      // network switches. Native requests are also not subject to CORS.
      enabled: true,
    },
    LiveUpdate: {
      // Rollback protection: if a freshly applied OTA bundle doesn't call
      // `ready()` within 10s of app start, revert to the bundled version.
      readyTimeout: 10000,
      autoDeleteBundles: true,
    },
  },
};

export default config;
