import { readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

const pkg = JSON.parse(
  readFileSync(join(import.meta.dirname, "package.json"), "utf8"),
) as { version: string };

const validateProductionApiUrl = (
  mode: string,
  apiUrl: string | undefined,
): Plugin => ({
  name: "validate-production-api-url",
  apply: "build",
  buildStart() {
    if (mode !== "production") {
      return;
    }
    if (!apiUrl) {
      throw new Error("VITE_API_URL is required for production builds");
    }
    if (!apiUrl.startsWith("https://")) {
      throw new Error(
        "VITE_API_URL must use https:// in production builds (http is dev-only)",
      );
    }
  },
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const apiUrl = process.env.VITE_API_URL ?? env.VITE_API_URL;

  return {
    plugins: [react(), validateProductionApiUrl(mode, apiUrl)],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    server: {
      host: true,
      port: 5173,
    },
  };
});
