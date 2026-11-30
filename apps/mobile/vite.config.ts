import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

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
    server: {
      host: true,
      port: 5173,
    },
  };
});
