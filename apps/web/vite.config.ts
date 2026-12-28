import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type PreviewServer, type ViteDevServer } from "vite";

const contractsEntry = fileURLToPath(
  new URL("../../packages/shared-contracts/types/index.ts", import.meta.url),
);
const webDir = fileURLToPath(new URL("./", import.meta.url));
const sharedContractsDir = fileURLToPath(
  new URL("../../packages/shared-contracts", import.meta.url),
);

// Dev server talks to the API directly; in Docker, Nginx does this routing instead.
const apiTarget = process.env.API_PROXY_TARGET ?? "http://localhost:8000";

function webglHeaders(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((request, response, next) => {
    const match = /^\/webgl-build\/.+\.(wasm|js|data|json)\.br(?:\?|$)/.exec(request.url ?? "");
    if (match) {
      const types: Record<string, string> = {
        wasm: "application/wasm", js: "application/javascript",
        data: "application/octet-stream", json: "application/json",
      };
      response.setHeader("Content-Encoding", "br");
      response.setHeader("Content-Type", types[match[1]]);
    }
    next();
  });
}

export default defineConfig({
  plugins: [react(), { name: "unity-brotli", configureServer: webglHeaders, configurePreviewServer: webglHeaders }],
  worker: { format: "es" },
  // Prebundle the worker dependency before the first camera use in development.
  optimizeDeps: { include: ["@mediapipe/tasks-vision"] },
  resolve: {
    alias: {
      "@contracts": contractsEntry,
    },
  },
  server: {
    port: 5173,
    // The shared contracts live outside this app's root.
    fs: { allow: [webDir, sharedContractsDir] },
    proxy: {
      "/api": { target: apiTarget, changeOrigin: true },
      "/ws": { target: apiTarget, ws: true, changeOrigin: true },
    },
  },
});
