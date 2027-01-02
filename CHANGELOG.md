# Changelog

All notable changes to MyDevTools. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.10] — 2027-01-02

A quieter theme to choose, and a Workspaces sidebar that leads with what is waiting on you.

### Added

- **Appearance**: a Monochrome theme preset sits beside the default one. It holds the whole interface at zero saturation apart from the destructive, success and warning colours, and keeps your accent for focus rings and links only. Charts keep their coloured palette so series stay apart. Picking it turns the glass material off, and it covers light and dark mode.

### Changed

- **Workspaces**: the sidebar groups sessions by what they need from you — Needs you, Working, Done, Idle, Shells — and within a group by project, then by longest wait. Each row carries the agent or shell icon, branch, how the status was read ("via hooks", "via screen", "via shell") and how long it has been blocked. Status marks now differ by shape as well as colour, everywhere they appear.

## [0.2.9] — 2026-12-21

The window gets one header across its full width, and the app sheds a tool and a half.

### Added

- **Dashboard**: "Browse all tools" shows each tool's description again. The compact cards on the home screen stay as they are.

### Changed

- **Shell**: the header now spans the whole window, above the sidebar and the content pane, as a single glass capsule holding the wordmark, the sidebar toggle, the open-tool tabs and the ⌘K button. The brand and the macOS traffic lights move out of the sidebar into it — the traffic lights sit on the capsule itself, so the sidebar opens straight into its search row.

### Removed

- **Code Snippets** is gone: page, components, store, registries and translations in all 27 locales. Snippets already saved are left untouched in the local database, and existing audit history still reads.
- **API Client**: "Open folder as collection" is gone — both the toolbar button and the empty-state one. Folders opened earlier keep loading, watching for changes on disk and saving back; what is gone is the way to add a new one. Import → "Import Bruno folder as a copy" is unchanged.

## [0.2.8] — 2026-12-20

Triage board returns for workspaces; website accessibility, performance and platform-aware download; glass surfaces now blur in all browsers.

### Added

- **Workspaces**: triage board (⌘B) brings back the terminal agent cockpit. Shows every pane as a card in four columns: **Waiting on you → Ready for review → Working → Idle**. Cards display agent, project/pane name, status, branch, age, blocked reason, and last 6 terminal lines (blocked/done only). Quick reply types into the pane. Navigate with **j/k**, focus pane with **↵**, reply with **r**, mark seen with **e**. Strings restored in all 27 locales.

### Fixed

- **Website**: glass blur now works in all browsers. `-webkit-backdrop-filter` is declared first so both it and the unprefixed form survive minification.
- **Website**: 15 accessibility, platform, and usability issues in one branch: dead CTAs removed, platform consistency ("Windows builds coming soon"), title SEO with acronym map (API/SQL/JSON/S3/MongoDB), skip link added, mobile menu (Radix Dialog with focus trap and Escape close), aria-labels on search, reduced-motion support, search result aria-status announcement.
- **Website**: landing page performance and accessibility: CRT boot shortened to 1s (sessionStorage prevents replay), platform-aware hero CTA (macOS → .dmg, Windows/mobile → /download, Linux → /download#linux), header blur fixed, color contrast raised from 3.6:1 to 4.9:1 on gradient CTA and 5.7:1 on badge, invisible-without-JS fixed, reduced-motion no-scroll-reveal, mobile comparison table responsive.

### Changed

- Dependencies: 20 minor/patch updates; monaco-editor excluded from Dependabot to prevent unnecessary updates.


All notable changes to MyDevTools. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.7] — 2026-12-14

Workspaces is the focus: agents start in one keystroke, commands always land in a shell, and the sidebar stops re-rendering and re-polling the whole tree. Password Manager gets its grid view back.

### Added

- **Workspaces**: agents lead the "+" menu, ⌘⇧T opens a tab on the last-used agent, and a project with no tabs offers "Start \<agent\>".
- **Workspaces**: Stage all / Unstage all on each Changes section header.
- **Workspaces**: the @-mention list and search results work from the keyboard (↑/↓, Enter/Tab), and search says "Searching…" while it runs.
- **Password Manager**: the grid view is back on desktop, next to the sort control. The choice is remembered; the list with its detail panel stays the default.

### Fixed

- **Workspaces**: a prompt meant for an agent is never run as a shell command — repeating a prompt only targets agent panes, and a pane whose agent quit is skipped.
- **Workspaces**: the Git menu and branch switch type into a shell pane, splitting one off when every pane is an agent.
- **Workspaces**: ⌘K opens the command palette from a terminal (Clear moves to ⌘⇧K); ⌘1–9 and ⌘⇧[ ] follow the on-screen tab order.
- **Workspaces**: unsent prompt and New task drafts survive, a second queued prompt is appended instead of replacing the first, and "Changed on disk" offers Overwrite.
- **Workspaces**: projects that fail to load show a Try again panel instead of an empty sidebar.
- **Sidebar**: labels in the collapsed rail appear at once instead of after about a second.
- The resume banner sits under the terminal instead of covering the prompt.

### Performance

- **Workspaces**: git reads are tiered — the open project's folders every 5 s, the rest every 30 s, and any folder the moment a pane in it stops running. The Changes panel hands its counts to the sidebar instead of both reading the same folder.
- **Workspaces**: a pane change re-renders only what it touches; project rows, split panes and the tab bar read their own state, and the prompt box loads files, requests and schemas on the first `@` rather than on open.
- **Sidebar**: rows take stable callbacks, so memoized rows really skip.

## [0.2.6] — 2026-12-11

JSON Studio replaces the JSON Formatter and JSON Visualizer; Tasks and Password Manager now work from the keyboard, with a list and a detail panel; Notes gains a Trash. The API client says why a request failed, and Environment Manager and API Keys no longer lose or quietly change what you typed.

### Changed — read before upgrading

- **JSON Formatter and JSON Visualizer are now JSON Studio.** The old paths, pinned tools and open tabs open JSON Studio, and saved documents carry over.
- **Deleting a note moves it, with its sub-pages, to the Trash.** Before, deleted notes stayed on disk while the app called them gone; "Delete forever" and "Empty Trash" now really remove them.
- **Email Validator no longer has a mailbox check.** It only repeated the MX result. The tool now says plainly that no mail server is contacted.
- **Tasks opens in the list view** and loads every task. Its own ⌘K palette is gone; its commands are in the app palette while Tasks is in front.
- **API Keys refuses duplicate names and names with curly braces**, because `{{vault.<name>}}` could never reach the second key. To edit one of two keys that share a name, give it a new name.

### Added

- **JSON Studio**: one document shown as tree, graph, table, chart, query, convert, compare and schema views, with tabs, file open, YAML/XML/CSV detection and unsaved work that survives a restart.
- **Tasks**: keyboard-first list (J/K, X to select, S/P/D/L pickers, ? for every shortcut), editing in a side panel, task ids (T-42), bulk edit, filter chips and saved views.
- **Password Manager**: list with a detail panel, Vault Health filters, keyboard shortcuts, password history (last 5), favourites and undo after delete.
- **Notes Trash** with restore, and Undo when a template replaces text.
- **Email Validator bulk mode**: paste or open a file, addresses found in any column, duplicates removed, progress, cancel, retry, status filters and export.
- **API client**: a Retry button on failed requests; typing a query string in the URL fills Params and editing Params rewrites the URL; the URL bar spans the full width.
- **API Keys**: "Copy reference" puts `{{vault.<name>}}` on the clipboard, ready for a request or terminal.
- **Settings**: edit your display name and photo in place; backups ask for the passphrase twice.

### Fixed

- **Failed API requests say what went wrong** (DNS, refused, timeout, TLS…) and how long it took, instead of "0 · 0ms · 0.00 KB".
- **API Keys**: the edit form no longer resets while you type; names and keys are trimmed, so a stray space no longer breaks auth or `{{vault.*}}` lookups; copied keys and secrets clear from the clipboard after 30 s; the mask shows at most a fifth of a key.
- **Environment Manager**: a value without a key, an invalid key or a repeated key is flagged instead of being dropped on save; closing with unsaved edits asks first; search finds variable names; typed text in the paste box can be merged.
- **Password Manager**: editing an entry no longer resets its password age, and the generator's randomness is unbiased.
- **Tasks**: tasks past the first ten show up, clearing a due date saves, undoing a delete brings back the whole task, filter submenus open, and a task due today is not "Overdue".
- **Email Validator**: a lookup that fails offline says "Not checked" with a retry, instead of marking every address invalid.
- Entries that cannot be decrypted are reported in Password Manager, Environment Manager and API Keys instead of being hidden.
- Tasks, Environment Manager and API Keys strings that were English-only are translated in every language.

## [0.2.5] — 2026-12-10

A home screen that starts from your own work, and a safer, more capable Notes. The dashboard now lists your latest requests, notes, open tasks and connections; Notes gains Markdown import, links between notes and note search from ⌘K, and no longer loses a branch, sub-pages or an agent's text to a move, a delete or an autosave.

### Changed — read before upgrading

- **The dashboard is shorter.** The greeting stays; the stats strip, tagline and the page's own search box are gone (⌘K searches everything). "Popular tools" is now "Start here" and only shows while the home screen is otherwise empty.
- **Deleting a note says how many sub-pages go with it.** Delete was always recursive and permanent; the dialog now says so.

### Added

- **Continue where you left off** on the dashboard: your latest API requests, notes, open tasks and database connections. Request URLs are shown without query strings or credentials, and note titles are hidden while the vault is locked.
- **Import Markdown** into Notes: one or more `.md` / `.txt` files (up to 5 MB each); a leading `# heading` becomes the title.
- **Links between notes**: ⌘/Ctrl-click `[[Note title]]` to open that note.
- **Notes in ⌘K**: type a title to open a note. Notes appear only while the vault is unlocked.
- Notes remembers the last open note, the sort order and expanded folders across restarts, and a dashboard row opens that exact note.

### Fixed

- **Moving a note under one of its own sub-pages is no longer possible.** It made the whole branch disappear from the sidebar; a branch that already loops now shows at the top level.
- **An agent's `notes_append` is no longer overwritten** by the editor's next autosave when the note is open: the editor reloads the note.
- **A failed note save says "Not saved"** instead of "Ready", and Save retries it.
- Sorting now applies to sub-pages, and body search covers every note instead of stopping at 500.
- Delete, move, pin and icon changes that fail show why instead of failing silently.
- HTML export escapes the note title.
- Dashboard and Notes strings that were English-only are translated in every language.

## [0.2.4] — 2026-12-06

A hardening release for 0.2.3's agent features. The paths agents use to reach your databases, API client and approval prompts are tighter; several things the 0.2.3 notes promised now actually hold — schedules that fire with the tab off screen, a task sheet that starts on a new branch, a typed prompt that is never lost; and Workspaces does far less work in the background.

### Changed — read before upgrading

- **Agent database queries run exactly one statement per call**, checked by the database server itself, not only by the app. A call with two statements is refused.
- **Notes tools need the vault unlocked** like the database and API tools, and a lock while a call runs drops its answer. `env_list` now does what it was written to: with the vault locked it still lists the API client's environments and says the rest is locked.
- **Clearing the agent activity log asks first**, and says it clears every project's log, not just the one on screen.

### Fixed

- **Schedules fire with their tab off screen.** A schedule created its tab on time, but the tab's shell only started once you opened it. Workspaces now starts any tab with a command waiting, and a fired schedule opens Workspaces behind the tool you are in.
- **The task sheet starts on "New branch" again.** It read whether the project is a git repo before git had answered, so it opened on "Project folder" and created tasks without a worktree.
- **A prompt the pane refuses stays in the prompt box** instead of being cleared, and a repeated prompt only counts a run that actually landed.
- **Checks and worktree teardown can no longer hang.** A timeout killed the shell but not what it started (node workers, rustc), which kept the output open forever. A check now runs in its own process group and takes its children with it.
- **Undoing an agent's turn removes files with non-ASCII names** (`café.txt`); git returned them quoted, so restore left them behind.
- **An agent tool call that timed out is not started late.** A hidden, throttled window could pick up a call after the agent was told it timed out — and the agent's retry then wrote twice. Timeouts now show in the activity log, and the agent is told the call may still finish.
- **macOS release builds are no longer stripped.** Xcode 27's `strip` misaligned the binary's string table, which damaged the Intel half of the universal 0.2.3 build.
- The 0.2.3 Linux release briefly listed the `linuxdeploy` tool as `MyDevTools-aarch64.AppImage`; only MyDevTools packages are published now.

### Improved

- **Search history**: each agent session log is parsed once until it changes, instead of re-reading up to 200 of them on every query (about 200 ms to 3 ms on a large project).
- **Undo checkpoints** hash only the files that changed instead of the whole worktree on every agent turn (about 10× faster on a mid-sized repo).
- **Git polling** keeps the line counts of new files until they change, instead of re-reading up to 2 000 of them every 5 seconds.
- The sidebar's clocks and the agent usage poll pause while Workspaces is hidden; an idle pane no longer re-renders every 5 seconds.
- The SQL results table no longer reloads the database schema on every keystroke elsewhere in the query pane.
- MongoDB reads are capped at 30 s on the server, like SQL queries.
- Call durations in the activity log are formatted for your language.

### Security

- Agent database queries can no longer change data through a read-only connection.
- An agent's own saved API request runs with nothing from your environments, collection variables or inherited headers, and every error from `api_run` is masked like its response.
- Secrets echoed back by a server are masked URL-encoded, JSON-escaped and base64-encoded too (a password inside a `Basic` header included), and before the response body is cut, so no partial secret survives the cut.
- Allow/Deny from the sidebar lands only on the prompt it showed: a second approval prompt from the same tool no longer receives an answer meant for the first.

## [0.2.3] — 2026-12-05

Workspaces learn to work *with* the agents running in them. A project can let its agents read its tasks, a database you allowed, the API client, your notes and to-dos, and the names of your environments — over a local MCP server, each behind its own switch, every call logged, and nothing the vault protects reaching an agent while the vault is locked. The other direction gets shorter too: write a prompt to an agent without clicking into its pane, point it at a file, a failure, a request or a table with `@`, answer its approval prompt from the sidebar, and undo its last turn from the Changes panel. Tasks get a proper start sheet, setup and teardown commands, checks, and a "Ready to review" list; schedules fire app-wide and keep their results.

### Changed — read before upgrading

- **Schedules fire whenever the app is open**, not only while the Workspaces tool is on screen. A schedule asked for at 09:00 now opens its tab at 09:00 even if you were in the API client.
- **"+" is the launch menu.** The chevron beside it is gone; the menu leads with a plain terminal tab (⌘T), then tasks, env and secrets tabs, agents, saved commands and layouts.
- **The workspace header is two rows**: the task and its actions ("Open in", git, files) on top, the tab strip below. Splitting, maximize and close pane moved to a "…" menu at the end of the tab row, each item naming its shortcut.
- **Labels say task, tab and project** where they used to call a tab a "workspace", in all 27 locales.

### Added — Agents and the app (MCP)

- An MCP server inside the app binary (`mydevtools mcp`) and an `mdt-mcp` shim in every pane's PATH. A pane's agent gets the config only when its project has a tool group switched on; Claude Code is registered automatically, and Settings copies the config for any other agent.
- **Tasks**: `tasks_list` — the project's task tabs with branch, base, PR, port, review state and status.
- **Databases**: `db_list_connections`, `db_schema`, `db_query`, `db_explain` for PostgreSQL, MySQL, MariaDB and SQLite, and `db_schema`/`db_find` for MongoDB. Read-only is set by the app on every call, never taken from the agent or the saved connection, and the server opens a read-only session. Per-connection switches in Settings; caps of 500 rows, 2 000 characters a cell, 30 s and one statement per call.
- **API client**: `api_list`, `api_run`, `api_last_response`, `api_save_request`. A run uses the same collection runner as the UI. Every resolved secret is masked out of the status, headers and body. A request an agent saved is marked "from agent" and cannot resolve `{{vault.*}}` or `{{env.*}}` until you save it yourself; agents cannot save scripts.
- **Notes and to-dos**: list and read notes, append below a note (never overwrite or delete), list and add to-dos (tagged `agent`). Notes have their own switch.
- **Environments**: `env_list` gives environment and variable *names* only. No tool reads a value, and a test holds that.
- **Activity log**: every agent tool call — the request, never the result — with outcome and duration, in an Activity tab of the Changes panel and on the dashboard Activity page. Kept to the newest 5 000.

### Added — Talking to agents

- **Prompt box** (⌘⇧P, or "Send a prompt" in the sidebar): write to any pane running an agent and send with ⌘↵. A pane mid-turn gets it when it is idle; shell panes are never offered.
- **`@` mentions** in the prompt box insert a file from the pane's checkout, the command that just failed, a saved API request or an allowed database table — as plain text you can read before sending.
- **Ask an agent** from where the app already has the context: a failed or finished SQL statement, an API response (secrets masked), a changed file, or a failed command block. Each fills the prompt box and stops; nothing is sent on a click.
- **Answer a blocked agent** from the Needs-you box: Allow or Deny for Claude Code's approval prompts. The app re-reads the pane's screen before sending the key and refuses if the prompt changed.
- **Undo an agent's last turn** from the Changes panel. A checkpoint of the worktree is taken when each turn starts (private refs, never in your log or a push); restoring previews what changes and is itself undoable. The panel says when a folder is too big to checkpoint.
- Agent panes are named after their first prompt and show the tool they are about to run, read from Claude Code's hooks with secrets masked.
- Search finds prompts you typed to Claude Code or Codex in this folder and opens a tab resuming that conversation.
- A button in terminal settings installs three `mdt-*` skills into the project's own `.claude/skills/`, after showing the exact paths.

### Added — Tasks

- **One sheet for starting a task**: name, where it runs (project folder, a new branch off any base, an existing branch, or a pull request), which installed agent, an environment set, a layout and a first prompt. Each pane gets `TASK_PROMPT` and a free `TASK_PORT`.
- Worktrees from a new branch, an existing branch or a PR (`gh pr checkout`, forks included).
- A project file can name a worktree `setup` and `teardown` command; both wait on trust for that file's exact text, like everything else it can run.
- **Checks**: run a project command marked `check` against a task without opening a pane. The tab bar and sidebar show pass/fail, and a failing check can be handed to an agent with its output quoted. Optionally run whenever a task's pane finishes.
- A **Ready to review** box lists every finished, unread task across projects with its PR and diff size. Tasks can be pinned.
- Sidebar rows show the task's diff size (+12/−3) and how long a running pane has been running, and warn when another task of the same project is changing the same files.
- ⌘K reaches the new-task sheet, schedules, the prompt box, each project command and each saved layout, from anywhere in the app.
- Schedules can run every N minutes, in their own worktree, with an environment set, and keep the exit code and duration of their last 20 runs. "Run now" in the dialog.
- **Repeat a prompt** into an agent pane every few minutes, for up to a day — a nudge, dropped rather than queued if it would land mid-turn.
- "Open in" shows each app's real icon and adds Antigravity and GitHub (the repo's own page, Enterprise hosts included). Only installed editors are listed.
- The agent list in "+" and ⌘K shows only the agent CLIs installed on this machine (nine candidates).

### Improved

- **Large SQL results**: PostgreSQL and MySQL/MariaDB results are streamed, so rows past the limit are counted and dropped instead of held in memory — a `SELECT *` on a huge table no longer risks exhausting it. The results table renders only the rows on screen, so scrolling 5 000 rows stays smooth.
- Wherever a locked vault blocks you — env and secrets dialogs, a refused saved layout, the status bar — there is now an Unlock vault button.
- Search, Schedules and Add project moved to the top of the workspace sidebar.

### Fixed

- Opt-in usage telemetry was a silent no-op in builds whose key came from a `.env` file: Vite never copied it into the build. It is read now (a real environment variable still wins).
- A task started from inside a worktree was created nested under that worktree's folder instead of beside the main checkout.
- Tab numbering restarts once every tab is closed.

### Security

- A tool that reads anything the master key protects checks the lock before it runs **and** before its answer goes back, so locking the vault mid-query drops the rows rather than handing them over.
- Calls refused at the project gate are now logged too.
- A pane's token cannot reach another project's tools — the project is read from the authenticated pane, never the request — now pinned by a test.
- The prompt box refuses control characters and wraps multi-line text in bracketed paste, so what a pane receives is exactly what the box showed.

### Known limitations

- Schedules and repeated prompts still need the app to be open.
- Allow/Deny from the sidebar covers Claude Code's approval prompts only; Codex prompts stay unanswerable until each is verified.
- Agents cannot use Redis, Firestore or Elasticsearch connections — only engines with a read-only session the server can guarantee.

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
