# MyDevTools — Codex instructions

Offline developer workstation (API client, database clients, S3 drive, encrypted vault, formatters, notes/snippets/tasks), being trimmed to a focused core. Architecture doc: `docs/ARCHITECTURE.md`. Never state a tool count in public copy (the set keeps shrinking) — name the flagship capabilities instead. `docs/` is public (README translations in `docs/readme/`); only `docs/superpowers/` is gitignored. Maintainer-only punch lists live in `.Codex/`.

## Product model (current direction — do not regress)

- **The desktop Tauri app is the product.** Fully offline, no server. **No accounts, no sign-in, no activation** — the app opens straight to the dashboard. Never reintroduce auth, Firebase, or a backend.
- **Free & open source (AGPL-3.0).** No plans, no pricing, no paywalls — never reintroduce them. "Free & Open Source" page; `/account/plan` redirects to `/download` (shipped desktop builds hard-open the URL).
- **Web (`apps/web`) = marketing/SEO only**: landing, SEO pages (download CTAs). No login, no dashboard, no API routes except `/api/app-version` (updater). Never reintroduce web tool pages or cloud sync.
- Identity is local: fixed `uid` `"local"` from `utils/useAuth`, editable display name/avatar in local preferences (`useAppUser`).
- All app data goes through `lib/backend-api.ts` / `lib/desktop/api-fetch.ts` → Tauri `local_api` → SQLCipher. The `/api/v1/...` paths are the local Rust router's contract, never HTTP.
- Vault/masterkey creation is offline-only (desktop Rust mirror).
- Usage analytics = `lib/telemetry.ts` only: opt-in, anonymous (rotating session id, app version, locale), two events (`app_started`, `tool_opened {tool}`). Never send tool input, paths, or any stable id. Vercel Analytics / Clarity are marketing-site-only — never re-add them to `apps/desktop-ui`.

## Monorepo (pnpm)

| App | Role |
|---|---|
| `apps/desktop-ui` | React UI (Vite + react-router) the Tauri app builds from — **all tool work happens here** (originally a clone-then-prune of apps/web; no longer a Next app) |
| `apps/desktop` | Tauri v2 shell — SQLCipher keyed by macOS Keychain, native Rust DB drivers |
| `apps/web` | Marketing/SEO site (Next.js 16, React 19, Tailwind, shadcn/ui, next-intl) |
| `packages/cli` | `mdt run` collection runner for terminals/CI — runs desktop-ui's runner sources directly (`register.mjs`); collection YAML spec in `packages/cli/COLLECTION-FORMAT.md` (doc drift is tested) |

## Build / verify

- `pnpm exec` is broken (implicit install fails on ignored build scripts). Use repo-local bins: `./node_modules/.bin/tsc --noEmit`, `./node_modules/.bin/jest`, `./node_modules/.bin/vite`. Node at `/Users/max/.nvm/versions/node/v24.18.0/bin`.
- `apps/desktop-ui` has no Next.js: routes live in `src/routes.tsx`, i18n is `use-intl` fed by `src/i18n/locales.ts`, the entry is `src/main.tsx` + `index.html`. Only `apps/web` is still a Next app.
- Known pre-existing failing suite (ignore): react-window (`react-window` is not installed).
- Rust: `cargo check` / `cargo test` in `apps/desktop/src-tauri`.
- Desktop-ui: `pnpm dev:tauri` (sets `NEXT_PUBLIC_TAURI=1`), `pnpm build:tauri`.

## Adding a tool

Per-tool files (`page.tsx`, `components/<slug>/<slug>-layout.tsx`, pure logic in `lib/<slug>.ts` + jest test) **plus a route entry in `src/routes.tsx`** (path + `handle.title`; `src/__tests__/routes.test.ts` fails if a registered tool has no route) **plus six registries**: `lib/metadata.ts`, `lib/route-config.ts`, `lib/tab-registry.tsx`, `lib/tool-categories.ts`, `lib/tool-i18n.ts`, `components/sidebar/data/sidebar-data.ts`. Then i18n: `Navigation.<key>`, `Dashboard.tools.<key>`, top-level `<Namespace>` block in `messages/en.json` **and all 26 other locales** (preserve ICU plurals; ru/uk/pl/cs need few/many, ar full set). This list now applies to `apps/desktop-ui`.

## Design patterns (follow these)

- Before making visual changes to MyDevTools desktop, read and follow the root [DESIGN.md](DESIGN.md). It governs new visual work.
- Every user-visible string through `useTranslations("<Namespace>")` — no hardcoded UI text.
- Async mutations (notes/vault) can throw user-facing reasons (vault locked, no workspace). Wrap in try/catch and `toast.error(message)` (sonner) — never let them bubble as uncaught rejections.
- Failed autosave: set dirty flag back to true and reset save state so the next edit retries — never silently drop edits.
- Collapsible sidebar sections: header button with `IconChevronRight` (`rotate-90` when open) + framer-motion `AnimatePresence` height/opacity collapse, `overflow-hidden`, ~0.2s; render nothing when the section is empty.
- `React.memo` on list-item components in long sidebars.
- **Visual design = `apps/desktop-ui/DESIGN.md` (Adaptive Liquid Glass).** Glass only via the `.liquid` / `.glass*` / `.glass-card` material classes (no raw `backdrop-*` — lint-enforced), editors/tables/inputs solid, tokens only (no raw zinc/gray/hex, no `dark:` color pairs), user accent via `primary` (never per-category hues), `font-mono` only for code/data, no gradients/glows/hover lifts.
- Tool headers: `ToolPageHeader` + `RevealItem`. Sidebar icons @tabler, route-config icons lucide (`Image` imported `as ImageIcon`).

## Marketing/SEO copy rules

- Never say "online", "browser-based", "in your browser", "no install" in marketing prose/meta/JSON-LD. Say: desktop app, offline, local-first, on your device, privacy-first. No tool counts — lead with the API client, database clients and encrypted vault.
- **Never rename slugs/URLs**, even ones containing "online" — rewrite words, keep the URL.
- Marketing surface is English-only; 27 locales cover in-app UI only.

## Gotchas (learned the hard way)

- `position: fixed/sticky` silently breaks under an ancestor with `overflow: clip/hidden` or a blanket `position: relative` rule; unlayered CSS beats Tailwind `@layer utilities`.
- Play-once flags (loaders/intros): set on **completion**, not mount — React StrictMode double-mount hides them otherwise.
- Edit files with the Read/Edit tools, not shell `sed`/`cat`.
