/**
 * Points @monaco-editor/react at the bundled Monaco instead of a CDN.
 *
 * By default @monaco-editor/loader injects a <script> from
 * `cdn.jsdelivr.net/npm/monaco-editor@<v>/min/vs` at runtime. In an offline,
 * local-first desktop app that is wrong twice: the editor cannot open without
 * a network, and the webview — which holds decrypted vault contents — has to
 * trust a third-party script host in its CSP. `loader.config({ monaco })`
 * hands over a locally imported copy, so no request is made and
 * apps/desktop/src-tauri/src/csp.rs needs no remote allowance.
 *
 * Importing this module has side effects and must happen before the first
 * editor renders. It is imported from the three Monaco entry points, each of
 * which is already a lazy chunk, so Monaco stays out of the initial bundle.
 * Repeat imports are harmless: ES modules evaluate once.
 */
import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";

// Vite compiles each `?worker` import to its own bundled worker file.
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";
import CssWorker from "monaco-editor/esm/vs/language/css/css.worker?worker";
import HtmlWorker from "monaco-editor/esm/vs/language/html/html.worker?worker";
import TsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";

/**
 * Monaco asks for a worker per language. Without these, validation and
 * IntelliSense fall back to the main thread and the editor logs
 * "Could not create web worker".
 */
const WORKERS: Record<string, new () => Worker> = {
  json: JsonWorker,
  css: CssWorker,
  scss: CssWorker,
  less: CssWorker,
  html: HtmlWorker,
  handlebars: HtmlWorker,
  razor: HtmlWorker,
  typescript: TsWorker,
  javascript: TsWorker,
};

// `monaco-editor` already declares a global `MonacoEnvironment` (type
// `Environment`), so this assigns to it rather than redeclaring it.
(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    const Worker = WORKERS[label] ?? EditorWorker;
    return new Worker();
  },
};

loader.config({ monaco });

export { monaco };
