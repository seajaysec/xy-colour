import { defineConfig, loadEnv } from "vite";
import { existsSync, readdirSync, readFileSync } from "fs";
import { join, basename } from "path";

function devFolders(env) {
  return { xy: env.XYC_DEV_XY || "", field: env.XYC_DEV_FIELD || "" };
}
function devDisplay(env) {
  const folders = devFolders(env);
  const list = (dir) => dir && existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".svg") && basename(f) === f) : [];
  return {
    name: "dev-display",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url || "").split("?")[0];
        if (!url.startsWith("/dev-display")) return next();
        const rest = url.slice("/dev-display".length) || "/";
        if (rest === "/" || rest === "") {
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ xy: list(folders.xy), field: list(folders.field) }));
          return;
        }
        const m = /^\/(xy|field)\/([^/]+\.svg)$/.exec(rest);
        const file = m && folders[m[1]] && join(folders[m[1]], basename(m[2]));
        if (!file || !existsSync(file)) { res.statusCode = 404; res.end(); return; }
        res.setHeader("content-type", "image/svg+xml");
        res.end(readFileSync(file));
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
  plugins: [devDisplay(env)],
  server: {
    proxy: {
      "/open-xy": { target: "https://open-xy.com", changeOrigin: true, rewrite: (p) => p.replace(/^\/open-xy/, "") },
    },
  },
  base: "./",
  publicDir: mode === "ios" || mode === "device" ? false : "public",
  build: { target: "es2022", assetsInlineLimit: 100000000, ...(mode === "device" ? { emptyOutDir: false, rollupOptions: { input: "device/index.html" } } : {}) },
  };
});
