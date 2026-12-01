import fs from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react-swc";
import { defineConfig, type Plugin } from "vite";

function copyExtensionAssets(): Plugin {
  return {
    name: "copy-extension-assets",
    closeBundle() {
      const root = import.meta.dirname;
      const srcDir = path.resolve(root, "extension");
      const outDir = path.resolve(root, "dist-extension");
      fs.mkdirSync(outDir, { recursive: true });

      fs.copyFileSync(path.join(srcDir, "manifest.json"), path.join(outDir, "manifest.json"));
      fs.copyFileSync(
        path.join(srcDir, "service-worker.js"),
        path.join(outDir, "service-worker.js"),
      );

      const iconsSrc = path.join(srcDir, "icons");
      const iconsOut = path.join(outDir, "icons");
      fs.mkdirSync(iconsOut, { recursive: true });
      for (const file of fs.readdirSync(iconsSrc)) {
        if (file.endsWith(".png")) {
          fs.copyFileSync(path.join(iconsSrc, file), path.join(iconsOut, file));
        }
      }
    },
  };
}

export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [react(), tailwindcss(), copyExtensionAssets()],
  resolve: {
    alias: {
      "@/convex": path.resolve(import.meta.dirname, "./convex"),
      "@": path.resolve(import.meta.dirname, "./src"),
    },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
    ],
  },
  build: {
    outDir: "dist-extension",
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        sidepanel: path.resolve(import.meta.dirname, "sidepanel.html"),
      },
    },
  },
});
