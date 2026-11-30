import { readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const pkg = JSON.parse(
  readFileSync(join(import.meta.dirname, "package.json"), "utf8"),
) as { version: string };

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const apiUrl = process.env.VITE_API_URL ?? env.VITE_API_URL;

  if (mode === "production") {
    if (!apiUrl) {
      throw new Error("VITE_API_URL is required for production builds");
    }
    if (!apiUrl.startsWith("https://")) {
      throw new Error(
        "VITE_API_URL must use https:// in production builds (http is dev-only)",
      );
    }
  }

  return {
    plugins: [react()],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    server: {
      host: true,
      port: 5173,
    },
  };
});
