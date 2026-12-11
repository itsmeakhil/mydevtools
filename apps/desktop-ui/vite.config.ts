import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

/**
 * Desktop-only frontend. The packaged app loads the static build from `out/`
 * (apps/desktop/src-tauri/tauri.conf.json -> frontendDist), and `tauri dev`
 * points at the dev server on port 3000 (-> devUrl).
 *
 * Replaces next.config.ts. Nothing here is server-rendered: there is no server,
 * and the app opens straight to the dashboard with no accounts or activation.
 */

/** Baked into the bundle at build time; set APP_BUILD_ID in CI. */
function appBuildId(): string {
  return (
    process.env.APP_BUILD_ID ||
    (process.env.NODE_ENV === 'development' ? 'development' : 'local')
  );
}

export default defineConfig(({ mode }) => {
  // Vite only exposes `.env` files through `import.meta.env`; it never copies
  // them into `process.env`. Next did, and the `define` block below reads the
  // old names, so load them here — otherwise a key that lives in `.env` (the
  // Aptabase one) is baked in as '' and telemetry is silently a no-op.
  // A real environment variable still wins over the file.
  const fileEnv = loadEnv(mode, __dirname, 'NEXT_PUBLIC_');
  const env = (name: string) => JSON.stringify(process.env[name] ?? fileEnv[name] ?? '');

  return {
    plugins: [react()],
    resolve: {
      alias: { '@': path.resolve(__dirname, 'src') },
    },
    // The `NEXT_PUBLIC_` names are kept so no call site has to change. These are
    // literal text substitutions, so every read has to be a plain
    // `process.env.NAME` member expression — see the grep in jest's
    // `process-env-literals` test.
    define: {
      'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
      'process.env.NEXT_PUBLIC_TAURI': env('NEXT_PUBLIC_TAURI'),
      'process.env.NEXT_PUBLIC_SITE_URL': env('NEXT_PUBLIC_SITE_URL'),
      'process.env.NEXT_PUBLIC_APTABASE_KEY': env('NEXT_PUBLIC_APTABASE_KEY'),
      'process.env.NEXT_PUBLIC_APTABASE_HOST': env('NEXT_PUBLIC_APTABASE_HOST'),
      'process.env.NEXT_PUBLIC_APP_BUILD_ID': JSON.stringify(appBuildId()),
      'process.env.TAURI_BUILD': env('TAURI_BUILD'),
    },
    server: {
      port: 3000,
      strictPort: true,
    },
    worker: {
      // The comlink workers under components/api-client/workers are ES modules.
      format: 'es',
    },
    build: {
      outDir: 'out',
      emptyOutDir: true,
      // WKWebView on the oldest macOS the app supports.
      target: 'safari16',
      chunkSizeWarningLimit: 4096,
    },
  };
});
