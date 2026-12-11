## This app is a Vite + React SPA, not Next.js

It used to be a Next app, and this file used to carry a block that `next dev`
wrote into it. Next is gone from `apps/desktop-ui`; only `apps/web` (the
marketing site) is still a Next app, so nothing regenerates that block here.

What that changes if your instincts say "Next":

- **Routes are data, not files.** `src/routes.tsx` is the table, rendered by
  react-router. A `page.tsx` under `src/app/**` is just a component the table
  points at; adding one does nothing until it has a route entry.
  `src/__tests__/routes.test.ts` fails if a tool in `lib/route-config.ts` or the
  sidebar has no route.
- **No `layout.tsx`, no `metadata` exports, no server components.** Window
  titles come from each route's `handle.title`. `lib/metadata.ts` holds tool
  copy for the dashboard, not page metadata.
- **Import routing and lazy-loading from the facades**, never a framework
  directly: `@/lib/nav` (`useRouter`, `usePathname`, `useSearchParams`, `Link`)
  and `@/lib/lazy` (`dynamic`). `src/lib/__tests__/nav-imports.test.ts`
  enforces this.
- **i18n is `use-intl`**, not `next-intl`. The locale is read client-side in
  `src/i18n/locales.ts` and applied by `src/i18n/i18n-provider.tsx`; there is no
  request to read it from.
- **`process.env.X` must be a plain member read.** Vite substitutes that exact
  text; `process.env?.X` survives into the bundle, where `process` does not
  exist. Pinned by `src/lib/__tests__/process-env-literals.test.ts`.
- **Entry points:** `index.html` (pre-paint script, `#root`) and `src/main.tsx`
  (providers, then `RouterProvider`).

Commands: `./node_modules/.bin/vite` (dev), `pnpm build:tauri` (packaged
build), `./node_modules/.bin/jest`, `./node_modules/.bin/tsc --noEmit`.

## Desktop design

Before making visual changes, read and follow the repository root [DESIGN.md](../../DESIGN.md).
