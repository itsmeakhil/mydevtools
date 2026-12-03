# Changelog

All notable changes to MyDevTools. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.2] — 2026-12-03

The Terminal grows up into **Workspaces**: one tab per piece of work, with the project's git changes, its files, its pull request and its agents in the same window. Panes learn where a command started and ended, so a finished command carries its exit code and duration, printed file paths and local server URLs become clickable, and vault secrets can be handed to a pane without ever showing in its output. Underneath, the desktop UI drops Next.js for Vite — which is also why the language picker finally works in a packaged build and why the code editor and fonts no longer reach for a CDN.

### Changed — read before upgrading

- **The Terminal tool is now Workspaces**, at `/app/workspaces`. Open tabs, pins and favourites saved as `/app/terminal` are rewritten to the new path on first launch, so nothing disappears from your sidebar.
- **The triage board (⌘B) is gone.** The workspace sidebar, where every tab shows its branch, age, status and PR number, replaced it. ⌘B is now unbound rather than bound to nothing, so the keystroke reaches whatever runs in the pane again (tmux reads it as its prefix).
- **The language picker works in packaged builds.** Before, a packaged app was always English: the choice was written to a cookie nothing read back. Your language now lives in local preferences; an existing install adopts the choice it had stored and the local choice wins over the one in the database, so upgrading does not revert you.
- **The bundled code editor is pinned to Monaco 0.55.1** — the version the CDN was actually serving. The `^0.57.0` in `package.json` was never what shipped to anyone.

### Added — Workspaces

**Git changes**
- A changes panel (⌘⇧G) for the workspace's repo: status tree, commits and branches.
- Stage, unstage, discard (with a confirm) and commit from the panel, plus a diff of any file against its committed text.
- A git dropdown in the top bar: pull, push, update from the base branch, merge locally, view the PR, and the three merge methods. Nothing destructive runs on a click — `git` and `gh` commands are typed into the pane, visible and editable before you press enter.
- Pull request state from your local `gh`, polled per workspace folder, in a PR tab. Checks `gh` reports in a shape the app does not recognise count as pending, never as passed, so a green panel can't hide a broken build. A hung `gh` call is killed after 20 s and reads as "no PR", never as stale data; "gh is missing" is still told apart from "gh failed".

**Files**
- A files panel beside the changes panel: project tree with per-entry icons, expand/collapse, new file and folder, hidden-file toggle, and open in your editor.
- Folders sort first, by name or modified time.
- A file tab opens any file in Monaco and saves it. A changed mtime refuses the write instead of clobbering someone else's edit, and a failed save keeps the buffer dirty so the next attempt retries.
- The tree follows the open file tab, expanding to it and marking the row, and folds back when the tab closes. It also reloads on window focus, which catches a build or an agent writing files while you were in another app.

**Workspaces as things you pick**
- Every tab is a sidebar row with its branch, age, status and, once you have visited it, its PR number — struck through when the PR is no longer open.
- A top bar with the tab title and an "open in" split button (Finder, VS Code, Cursor, Zed); the choice is remembered.
- Search (⌘⇧F) finds open workspaces by name, recently closed ones, and lines in the current workspace's files, with case and regex toggles. Find-in-files runs `rg` with `--fixed-strings`, falling back to `git grep`, so a query is always a literal and never a shell word.
- Closed workspaces are kept (up to 200) and reopen to the same file or worktree. Reopening one types the resume command of the agent that was running there, and the agent's own picker chooses the conversation.
- Schedules: a timed tab per project — name, command, time of day and the weekdays you pick. No daemon and no cron syntax: the app has to be open for a schedule to fire, a schedule may fire up to 10 minutes late and then the moment passes, so opening the app at night never replays the day.
- Agent usage meters: a chip per rate-limit window for agents that record one locally. Only Codex does today, read from its own rollout files; an agent that reports nothing gets no chip, because a 0% meter would read as headroom.

### Added — Terminal panes

- Command blocks. Shells mark where each prompt ends (OSC 133), so hovering a finished command shows its exit code and duration and offers copy command, copy output (never the prompt) and run again. Works in bash 3.2–5.2 and zsh 5.9, including themes that rebuild `PS1`.
- Failed commands get a tick on the scrollbar; ⌘⇧↑ / ⌘⇧↓ jump between them. ⌘⇧C copies the last command's output.
- Click a file reference in pane output to open it at that line in your editor. Recognises `path:line:col`, `tsc`'s `file(line,col)`, Python tracebacks, Rust and Node locations, and `~/` and `./` paths; skips URLs, versions and plain words; and underlines only paths that exist in the pane's current directory. Editor choice (VS Code, Cursor, Zed or the system default) is in Terminal settings.
- Local server chips. A pane lists the `localhost` URLs it printed while something is still listening on them, and each chip opens the URL in your browser, hands it to the API Client as a new request, or copies it.
- Open a pane with secrets from your vault. Values are set as environment variables and masked everywhere the pane's output is shown or stored — live screen, scrollback, the replay after reattach, and the restore files. Values shorter than 8 bytes can't be masked safely and are named in a warning instead.
- Blocks, ticks and masking all survive a restart, because they are rebuilt from the replayed scrollback.

### Fixed

- The language picker had no effect in packaged builds; the stored choice is now read back and applied. (Also: no more flash of English or of a left-to-right layout before an Arabic or Hebrew UI settles — the theme class and `lang`/`dir` are set before the first frame.)
- MongoDB: queries holding Extended JSON wrappers (`{"$oid": …}`, `{"$date": …}`) were rejected with `unknown operator: $oid`. They are decoded to native BSON now; query operators like `$regex` are untouched.
- MongoDB: the query builder's field dropdown emptied itself — and hid the field you had picked — whenever a filter returned no documents. It now remembers every field seen in the collection.
- Closing a workspace asked for confirmation every time and only varied its wording. It asks when something would be lost: a running command, an agent waiting on you, helper panes, or unsaved edits.
- Opening a tool from a scrolled dashboard no longer starts you part-way down the new page.
- A failing code chunk (a stale asset after an update, say) showed a blank window with nothing to click. There is an error boundary around the app and around every lazily loaded page, with a Try again that actually retries the import.
- Schedules printed the stored 24-hour time next to a field showing 10:46 PM; both now use your locale's clock.

### Security

- The code editor is bundled locally instead of being pulled from `cdn.jsdelivr.net` at runtime. Editors open with no network, and the desktop Content Security Policy no longer trusts any remote script host inside the window that renders decrypted vault contents.
- Fonts ship with the app, so a fully offline launch no longer depends on a webfont request that cannot succeed.
- Secret masking covers the paths a review found open: helper panes inherit their parent's secrets, `mdt-term run`/`send` refuse text containing a masked secret (the shell would echo it into its history), overlapping secrets merge into one masked run, multi-line values match as the PTY prints them, and server URLs are re-masked after colour codes are stripped. The secrets dialog drops its decrypted values the moment the vault locks.
- Opening a file from pane output goes through Rust, so the webview is never handed a custom-scheme URL; paths are re-checked at open time, and line and column are percent-encoded.
- Find-in-files and search always pass the query as one argument, so a leading dash stays a query and nothing reaches a shell; regex search runs in linear time.

### Known limitations

- Schedules need the app to be open; nothing fires in the background.
- Usage meters exist only for Codex. Claude Code and the other agents keep no local record of their limit windows.
- Running a command again is offered only for single-line commands, while the pane is idle, in shells that mark the end of the prompt.

## [0.2.1] — 2026-11-20

Mostly an API Client release: it closes most of the gap with Bruno for day-to-day use. The Terminal becomes a place to run coding agents side by side: it shows which agent each pane runs and whether it needs you, starts tasks in their own git worktrees, and connects to your saved databases, environments and API requests.

### Changed — read before upgrading

- **"No auth" now means no auth.** Previously a request set to *No auth* silently used its folder's or collection's auth. Now it sends no auth. A new **Inherit** option takes the nearest folder/collection auth and is the default for new requests. Existing requests saved as *No auth* are migrated to *Inherit* on first launch, so nothing you have today changes behaviour. The database is backed up to `mydevtools.db.bak-v3` before the migration runs. (#439)

### Added — API Client

**Variables and scripting**
- Collection-level auth, headers, variables and pre/post scripts, inherited by folders and requests.
- Default headers, with a per-request option to leave any of them out.
- Global variables and secret environment variables.
- Dynamic variables (`{{$uuid}}`, `{{$timestamp}}`, …) and variable highlighting in the URL bar.
- Scripts: async/await, `pm.sendRequest`, chai-style `expect`, `require()` for `uuid` and `crypto-js`.
- A declarative Assertions tab for checks that need no script.
- Better imports: Bruno script globals, `pm.collectionVariables` and `pm.globals`.

**Collections and files**
- Open a Bruno folder in place. Edits are written back as `.bru` files, and changes made on disk show up in the app.
- `mdt run`: run collections from a terminal or CI, with the same HTML report as the app.
- Markdown docs on requests, folders and collections. Export a collection's docs as one offline HTML file.
- Sync a collection from its OpenAPI spec.
- Collections sidebar: search, drag and drop, duplicate, move, and workspace assignment.
- An unsaved-changes dot on tabs, and ⌘S saves in place.

**Requests and protocols**
- Client certificates (PEM and PFX), custom CA files, and a manual HTTP/HTTPS/SOCKS5 proxy.
- Digest auth answers the server's 401 challenge. OAuth 2 gains the password and refresh_token grants.
- Custom HTTP methods, binary file bodies and XML bodies.
- A per-request Settings tab for timeout, redirects, SSL verification and the cookie jar.
- Live Server-Sent Events streams, GraphQL subscriptions and NDJSON responses.
- Live gRPC calls, including client-streaming and bidirectional.
- GraphQL autocomplete and a schema docs explorer.
- A JSONPath filter for JSON responses.
- Import and export the cookie jar.

**Tools around requests**
- A Timeline tab that shows exactly what was sent, and when.
- Code generation for 16 clients, covering every auth type.
- Runner: sign requests with any auth type, run a selected subset, stop on the first failure, add a delay between requests, and export an HTML report.
- Mock server: choose the port and latency, start and stop it, read its request log, and match `:param` routes.
- A plugins dialog to add, enable, disable and delete plugins.
- A shared shortcut map, tab cycling, and ⌘K palette actions.
- All new strings are translated into the 27 supported languages.

### Added — Terminal

- Find in scrollback, zoom, clear, and faster GPU (WebGL) rendering.
- Jump between prompts. The status bar shows the shell's current directory.
- Agent status: panes show when a command is running, when an agent is blocked on you, and when it has finished. Works for Claude and about 20 other coding agents (Codex, Gemini, opencode, Cursor, Amp and more), read from their screens using herdr's detection rules. (#442, #444)
- The "needs you" list says why a pane is waiting and for how long, and puts blocked panes first. (#443)
- Each pane shows which agent it is running. (#445)
- Long shell commands (30 s or more) notify you when they finish or fail, with the exit code and how long they took. (#446)
- Start an agent or a saved project command from the new-tab menu. (#447)
- Start a task in its own git worktree, so agents working in parallel don't edit the same files. Closing the tab offers to remove the worktree; the branch is kept. (#448)
- After a restart, a pane that was running Claude or Codex offers to resume that session. (#449)
- Jump to any terminal pane from ⌘K anywhere in the app, and run terminal actions from it. (#450)
- Terminal settings: font, line height, cursor, scrollback, copy on select, and which notifications to show. (#451)
- Insert file paths from a file picker, quoted for the shell. (#452)
- Layout presets (side by side, stacked, three columns, grid of four), and saving a tab's layout. (#453)
- Screen reader announcements when a pane needs you, an optional screen reader mode, and a visible focus ring on the active pane. (#454)
- A keyboard shortcut sheet (⌘/), and how long a busy pane has been running. (#455)
- Open a saved database connection in its own CLI (`psql`, `mysql`, `sqlite3`, `redis-cli`), already signed in. (#457)
- Open a terminal tab with an Environment Manager environment's variables set. (#458)
- Run the current API Client request as `curl` in a terminal tab. (#459)
- A triage board (⌘B): every pane as a card, with what's waiting on you first and the longest wait on top. It shows the last lines of each pane's output, and you can reply to a pane from its card. (#462)
- Status shows who reported it (the program, the shell, or the screen), and the sources no longer contradict each other. Codex panes report a finished turn exactly through Codex's own `notify` hook; a `notify` you set yourself is never replaced. (#463)
- Inline images (sixel and iTerm) render in panes. ⌘V with a screenshot on the clipboard saves it as a file and types its path, which is how agents take images. (#464)
- Commit a project's launch commands and workspaces to `.mydevtools/terminal.json`. A workspace is a split layout with each pane's command, an Environment Manager set by name, and optionally its own git worktree. Nothing from the file runs until you trust its exact content, and any outside edit asks again. (#465)
- Agents can start helper panes with `mdt-term` (`run`, `send`, `read`, `wait`, `close`; `mdt-term --skill` explains it). Opt in per project in Terminal settings. Helpers show nested under the agent that started them, an agent can only drive its own helpers, there are at most 4 per agent, and helpers can't start helpers. Closing an agent asks, then closes its helpers too.
- Terminals come back after a restart, with their scrollback and working directory.
- Closing a terminal always asks first, with a stronger warning when a command is running or an agent is waiting for you. (#461)
- Restart a pane whose shell has exited. It opens in the same directory.
- A right-click menu on panes, plus shortcuts: ⌘⌥ arrows to move focus, ⌘1–9 to jump to a pane, ⌘⇧↵ to maximize.
- An Option-as-Meta setting, off by default so ⌥ still types characters like @ and € on non-US keyboards.
- The "needs you" badge is now a warning colour instead of an error red.

### Fixed

- Fixed a crash at launch on macOS: two windows both claimed to be the main window. (#438)
- Requests no longer send credentials to another site when they follow a redirect. Applies to both the app and `mdt`.
- Collection share links no longer contain literal credentials.
- Edits were sometimes lost after quitting right after opening a tab. They are now saved.
- SSE streams no longer break multi-byte characters that arrive split across chunks, and they respect the SSL verification setting.
- The sidebar and tab bar no longer redraw on every keystroke.

### Security

- Passwords and tokens handed to the Terminal (database CLIs, environments, API requests) reach only that pane's process as environment variables. They are never typed into the shell or its history, and never saved. Variables that would change how the shell starts, such as `PATH` or `LD_PRELOAD`, are refused. (#457–#459)
- Repo terminal configs are treated as untrusted: commands, environments and worktrees from `.mydevtools/terminal.json` run only after you approve that exact content. Control, bidirectional-override and zero-width characters are refused so the approval dialog shows exactly what runs, and the file is never read or written through a symlink. (#465)
- Helper panes are controlled over a local socket only your user can open, with a separate token per pane that panes can't derive for each other. Helpers run with your full access, outside any sandbox the agent itself runs in.
- Upgraded Next.js from 16.4.3 to 16.4.6 to pick up a security fix. (#438)
- Every webview page now has a Content Security Policy, which blocks scripts from sending data out through `import()`. (#435)

### Known limitations

- Files dragged from Finder can't be dropped into a terminal pane; use **Insert file path…** in the pane's right-click menu.
- Converting a PFX certificate uses the system `/usr/bin/openssl`, so it only works on macOS.

## [0.2.0]

Baseline for this changelog. Earlier changes are in the git history.
