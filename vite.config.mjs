import { defineConfig } from "vite";

export default defineConfig({
  server: {
    proxy: {
      "/open-xy": { target: "https://open-xy.com", changeOrigin: true, rewrite: (p) => p.replace(/^\/open-xy/, "") },
    },
  },
  base: "./",
  build: { target: "es2022", assetsInlineLimit: 100000000 },
});
