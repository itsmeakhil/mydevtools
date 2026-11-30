#!/usr/bin/env node
/**
 * Tauri desktop static build (apps/desktop-ui — desktop-only frontend).
 *
 * Usage: node scripts/build-tauri.mjs   (from apps/desktop-ui or repo root)
 * Output: apps/desktop-ui/out/   (tauri.conf.json -> frontendDist)
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const uiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const env = {
  ...process.env,
  TAURI_BUILD: "1",
  NEXT_PUBLIC_TAURI: "1",
};

const vite = path.join(uiRoot, "node_modules", ".bin", "vite");
const result = spawnSync(vite, ["build"], { cwd: uiRoot, env, stdio: "inherit" });

if (result.status !== 0) {
  console.error("build-tauri: vite build failed.");
  process.exit(result.status ?? 1);
}

// The app is a single-page bundle: one HTML entry, everything else chunked.
// A missing index.html means Tauri would load a blank window.
const outDir = path.join(uiRoot, "out");
const indexHtml = path.join(outDir, "index.html");
if (!existsSync(indexHtml)) {
  console.error("build-tauri: out/index.html is missing — Tauri would load a blank window.");
  process.exit(1);
}

const assetCount = existsSync(path.join(outDir, "assets"))
  ? readdirSync(path.join(outDir, "assets")).length
  : 0;
console.log(`build-tauri: OK — out/index.html + ${assetCount} bundled assets.`);
