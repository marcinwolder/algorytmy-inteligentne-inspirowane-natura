/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// /api goes to the FastAPI server in development (docs/12-ui.md 12.12).
// 127.0.0.1, not localhost: on Windows Node may resolve localhost to IPv6 (::1), while uvicorn
// listens on IPv4. Another port: ANTROUTE_API=http://127.0.0.1:8007 npm run dev
const API = process.env.ANTROUTE_API ?? "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: { "/api": { target: API, changeOrigin: true } },
  },
  build: { outDir: "dist", sourcemap: true, chunkSizeWarningLimit: 2000 },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
