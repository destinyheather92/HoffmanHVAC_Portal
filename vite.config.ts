/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createIntegrationsApi, describeConfig, readConfig } from "./server/api";

/**
 * Mounts the integration server's /api routes into `npm run dev` and `npm run preview`.
 * Secrets come from .env (never VITE_-prefixed, so they are never sent to the browser).
 * The static production build (dist/) has no /api, so the app falls back to simulated integrations.
 */
function integrationsApi(env: Record<string, string>): Plugin {
  const root = process.cwd();
  return {
    name: "hoffman-integrations-api",
    configureServer(server) {
      server.middlewares.use(createIntegrationsApi(env, root));
      server.config.logger.info(`  ${describeConfig(readConfig(env, root))}`);
    },
    configurePreviewServer(server) {
      server.middlewares.use(createIntegrationsApi(env, root));
      server.config.logger.info(`  ${describeConfig(readConfig(env, root))}`);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), ...(process.env.VITEST ? [] : [integrationsApi(env)])],
    test: {
      environment: "node",
      include: ["src/**/*.test.ts", "server/**/*.test.ts"],
    },
  };
});
