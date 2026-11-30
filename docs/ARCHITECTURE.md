# MyDevTools architecture

How the desktop app is put together, for contributors. User-facing docs live at
[mydevtools.tech/help](https://mydevtools.tech/help); the front door is the
[README](../README.md).

## One sentence

A React UI (`apps/desktop-ui`, built with Vite) runs inside a Tauri v2 shell
(`apps/desktop`);
everything the UI would normally ask a server for — storage, database drivers,
HTTP/gRPC, vault crypto — is answered by Rust on the same machine.

There is no MyDevTools backend, no account system and no sync service. The
marketing site (`apps/web`) is a separate, static Next.js app and never runs the
tools — the desktop UI carries no framework server half at all.

## Repository layout

```
apps/
├── desktop/                 Tauri v2 shell (Rust)
│   └── src-tauri/src/
│       ├── lib.rs           Tauri commands: local_api, http_request(_stream), proxy_grpc, mock_server_start
│       ├── router/          Local API router — one module per resource (notes, tasks,
│       │                    snippets, api_client, master_vault, preferences, workspaces, backup, …)
│       ├── db/              SQLCipher open/migrate, device key from the OS keychain
│       ├── dbtools/         Native drivers: Postgres, MySQL, MongoDB, Redis, SQLite
│       └── http/            reqwest proxy, gRPC over h2, mock server
│
├── desktop-ui/              Vite / React 19 SPA — every tool
│   ├── src/routes.tsx       The route table (react-router); window titles too
│   ├── src/main.tsx         Entry: providers + RouterProvider
│   ├── src/app/app/         One page.tsx per tool
│   ├── src/components/      Tool layouts, sidebar, command palette, shared UI
│   ├── src/lib/             Pure tool logic (unit-tested), crypto, local API client
│   ├── src/lib/desktop/     Tauri bridge: api-fetch.ts, updater, backup
│   ├── src/store/           Zustand stores
│   └── messages/            use-intl locale files (27 languages, en.json is canonical)
│
└── web/                     mydevtools.tech — marketing/SEO only (Next.js, static)
```

## Data flow

```
┌──────────────────────── Tauri window ─────────────────────────┐
│                                                               │
│   React SPA (apps/desktop-ui)                                 │
│     │  lib/backend-api.ts  →  lib/desktop/api-fetch.ts        │
│     │  "fetch('/api/v1/notes')"  is a *contract*, never HTTP  │
│     ▼                                                         │
│   invoke("local_api", { method, path, body })  ── Tauri IPC   │
│     │                                                         │
│     ▼                                                         │
│   Rust router (src-tauri/src/router/*)                        │
│     ├── SQLCipher (rusqlite, bundled)  ← key from OS keychain │
│     ├── dbtools/*   → your Postgres / MySQL / MongoDB / Redis │
│     └── http/*      → your API endpoints, gRPC, mock server   │
└───────────────────────────────────────────────────────────────┘
```

- **`/api/v1/...` paths** in the UI are routed by the Rust router, not by any
  web server. Keeping the REST-shaped contract means tool code reads like
  ordinary fetch code and is easy to unit-test.
- **Storage** is a single SQLCipher database in the app data directory,
  encrypted with a device key held in the macOS Keychain (`db/device_key.rs`).
  Schema migrations live in `db/migrations.rs`.
- **Vault data** (password manager, API keys, database credentials) is
  additionally encrypted with a user master password; the master key never
  leaves the machine. Creating/unlocking the vault is entirely offline.
- **Secure Files** (`router/secure_files/`) encrypts user-picked files into
  opaque `<random hex>.mydt` objects inside a folder the user chooses. Each
  `.mydt` is self-contained (Argon2id salt/params, per-file DEK wrapped by the
  key derived from the master password, XChaCha20-Poly1305 metadata + payload),
  so there is no index — listing scans the folder and decrypts headers. After
  the webview verifies the master password it hands it to Rust once
  (`/auth/master-vault/unlock`); the derived key lives only in `AppState` and
  is dropped on lock. Format spec: `docs/MYDT_FORMAT.md`.
- **Database clients** use native Rust drivers, so a connection goes straight
  from the user's machine to their database — nothing is proxied.
- **API client** requests go through `reqwest` in Rust, which is why the app
  is not subject to browser CORS rules. Streaming responses and gRPC use the
  same path (`http_request_stream`, `proxy_grpc`).
- **Updater** checks `github.com/itsmeakhil/mydevtools/releases/latest/download/latest.json`
  (Tauri updater, minisign-verified).

## Privacy boundaries

| Leaves the machine | Only when |
|---|---|
| API client / WebSocket / webhook traffic | you send a request to an endpoint you typed |
| Database connections | you configure a host and connect |
| DNS / WHOIS queries | you run those tools (public resolvers / RDAP) |
| Update check | the updater runs (GitHub Releases) |
| `app_started`, `tool_opened {tool}` | **only** if you opt in to anonymous usage stats — rotating session id, app version, locale; no tool input, paths or stable ids (`apps/desktop-ui/src/lib/telemetry.ts`) |

Nothing else. There is no crash reporter, no analytics SDK in the app and no
MyDevTools server to talk to. Marketing-site analytics exist only in `apps/web`.

## Identity

There are no accounts. `utils/useAuth` returns a fixed local `uid` (`"local"`);
the display name and avatar are local preferences (`useAppUser`). Historical
web-era routes such as `/account/plan` redirect to `/download` because shipped
builds still hard-open them.

## Tech stack

| Layer | Technology |
|---|---|
| Shell | Tauri v2 (Rust) |
| Storage | SQLCipher via `rusqlite` (`bundled-sqlcipher-vendored-openssl`), OS keychain via `keyring` |
| DB drivers | `tokio-postgres`, `mysql_async`, `mongodb`, `redis`, `rusqlite` |
| HTTP / gRPC | `reqwest` (HTTP), `h2` (gRPC framing, no tonic) |
| UI | Vite 8, React 19, react-router 8, TypeScript 5.9, Tailwind, shadcn/ui, Radix |
| Editors | Monaco (code, bundled locally — no CDN), Tiptap (notes) |
| State | Zustand |
| i18n | use-intl — 27 locales, chosen client-side (`src/i18n/locales.ts`) |
| Tests | Jest (`apps/desktop-ui`), `cargo test` (`apps/desktop/src-tauri`) |

## Adding a tool

See [CONTRIBUTING.md → Adding a new tool](../CONTRIBUTING.md#adding-a-new-tool):
per-tool files plus a route entry in `src/routes.tsx` and six registries
(`metadata.ts`, `route-config.ts`, `tab-registry.tsx`, `tool-categories.ts`,
`tool-i18n.ts`, sidebar data) and i18n keys in all 27 locales. Routes are an
explicit table now, not files on disk — `src/__tests__/routes.test.ts` fails if
a tool is registered but unrouted.
