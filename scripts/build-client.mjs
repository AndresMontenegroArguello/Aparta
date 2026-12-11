import { build } from "esbuild";

await build({
  entryPoints: {
    aparta: "reservations/static/reservations/src/main.js",
    transparency: "reservations/static/reservations/src/transparency.js",
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  outdir: "reservations/static/reservations/dist",
});
