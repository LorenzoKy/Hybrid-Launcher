// The web pages of Hybrid Launcher (Library, Downloads). `npm run build` writes them into ../HybridLauncher/wwwroot, which the
// app's build copies next to the exe and WebView2 serves from https://app.hl/ (WebHost.cs). `npm run dev` serves them with
// the mock bridge (src/bridge/mock.ts) for working on a page in an ordinary browser.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    outDir: "../HybridLauncher/wwwroot",
    emptyOutDir: true,
    target: "chrome120",
    // One small bundle: everything is local, and WebView2 reads it from disk.
    chunkSizeWarningLimit: 1000,
    sourcemap: false,
  },
  server: { port: 5178, strictPort: true },
});
