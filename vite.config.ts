import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { rechartsCompatEsm } from "./scripts/recharts-compat";

// https://vite.dev/config/
export default defineConfig({
  plugins: [rechartsCompatEsm(), react(), tailwindcss()],

  // Keep code that every page needs together; route and editor chunks stay lazy.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "initial", tags: ["$initial"] },
            // Avoid dozens of tiny requests without pulling route-only dependencies into startup.
            { name: "icons", test: /node_modules[\\/]lucide-react[\\/]/, minShareCount: 2 },
            {
              name: "controls",
              test: /src[\\/](lib[\\/](clipboard|clientId|useMobileLayout|useWideLayout|useReadingScroll|tags|textMetrics)|components[\\/]ui[\\/](button|reading-surface|Feedback))\./,
              minShareCount: 2,
            },
          ],
        },
      },
    },
  },

  // Prevent vite from obscuring Rust errors
  clearScreen: false,

  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8080",
        changeOrigin: true,
      },
      "/health": {
        target: "http://127.0.0.1:8080",
        changeOrigin: true,
      },
    },
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
