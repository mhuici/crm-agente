import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname, "server-only": new URL("./pruebas/vacio.ts", import.meta.url).pathname } },
  test: { include: ["pruebas/**/*.test.ts"], globalSetup: "pruebas/preparar.ts", setupFiles: "pruebas/base.ts", pool: "forks", maxWorkers: 2, testTimeout: 15_000 },
});
