import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

// The commit this build came from: CI passes GIT_COMMIT (short SHA); a local
// build asks git; otherwise "dev". An empty value counts as missing.
function gitCommit() {
  const fromEnv = (process.env.GIT_COMMIT || "").trim();
  if (fromEnv) return fromEnv.slice(0, 12);
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || "dev";
  } catch {
    return "dev";
  }
}

// The iPhone app needs only the logo from public/: no service worker, no web
// manifest, and none of the untracked files that may sit there locally.
function appPublicFiles() {
  return {
    name: "byb-app-public-files",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "logo.png", source: readFileSync(new URL("./public/logo.png", import.meta.url)) });
    },
  };
}

export default defineConfig(({ mode }) => {
  // `vite build --mode app` builds the iPhone app (app/index.html → dist-app/),
  // which Capacitor wraps. Everything else builds the web app as before.
  const isApp = mode === "app";
  return {
  plugins: isApp ? [react(), appPublicFiles()] : [react()],
  ...(isApp ? { root: "app", publicDir: false } : {}),
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
    __APP_VERSION__: JSON.stringify(pkg.version),
    __GIT_COMMIT__: JSON.stringify(gitCommit()),
    __BYB_APP__: JSON.stringify(isApp),
  },
  optimizeDeps: {
    esbuildOptions: { target: "es2022" },
  },
  build: isApp
    ? { target: "es2022", outDir: "../dist-app", emptyOutDir: true }
    : { target: "es2022" },
  server: {
    port: 5173,
    open: true,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
    },
  },
  };
});
