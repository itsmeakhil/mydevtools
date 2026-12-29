# Roadmap

Where MyDevTools is going, and roughly in what order.

This is a direction, not a delivery contract. Priorities move as issues come in,
and nothing here has a ship date. Items in **Now** are actively worked on; items
in **Next** are agreed direction; items in **Under consideration** are ideas that
have not been committed to.

Shipped work lives in the
[changelog](https://mydevtools.tech/changelog) and the
[releases](https://github.com/itsmeakhil/mydevtools/releases).

Want to influence this list? Open a
[feature request](https://github.com/itsmeakhil/mydevtools/issues/new/choose)
or join a [discussion](https://github.com/itsmeakhil/mydevtools/discussions).
Requests that come with a concrete workflow ("here is what I do today and why it
is painful") tend to move up.

---

## The constraints

Every item on this roadmap has to hold these. They are not up for negotiation,
and a feature that cannot be built within them will not be built:

- **Offline first.** The app works with no network. No feature may make a
  network connection mandatory.
- **No accounts.** No sign-up, no sign-in, no activation, no license keys.
- **No MyDevTools backend.** Your data stays on your device.
- **Free and open source.** Every tool, every feature, AGPL-3.0. No paid tier,
  ever.

---

## Now

Current focus: making the three main tools deeper and safer. The
[phase plan](docs/roadmap/PLAN.md) has the item-by-item status.

- **Safe connections**: read-only that holds on every database engine, a clear
  mark for production, and a way to stop a running query.
- **SQL depth**: indexes and foreign keys in the schema browser, table actions
  and a query plan viewer.
- **API client loops**: run a saved request from anywhere, pass a value to the
  next request without a script, and compare a response with a saved example.
- **Stability, performance and accessibility** across the shipped tools, and
  translation quality across the 27 shipped locales.

## Next

Agreed direction, not yet scheduled.

- **One workflow for every database**: the same history, saved queries, import
  and export for SQL, MongoDB, Redis, Elasticsearch and Firestore.
- **Agent tools for more agents and more engines.** Agents in Workspaces can
  already read the SQL and MongoDB connections you allow and run saved requests,
  without seeing a credential.
- **Keyboard shortcuts**: broader coverage and a discoverable shortcut reference.
- **More developer utilities**, driven by what people actually ask for in issues.

## Under consideration

Ideas we like, with nothing committed. Feedback genuinely decides these.

- **Extensibility.** Some way to add a tool without forking the app. Any design
  here has to keep the security model intact — a plugin system that can read
  your vault is not a plugin system worth having.
- **More database and storage targets** beyond PostgreSQL, MySQL/MariaDB,
  SQLite, MongoDB, Redis and S3-compatible buckets.
- **Deeper security utilities**, building on the encryption playground, key
  generation and certificate tooling.
- **Local automation**: chaining tools together for repeated workflows, on-device.
- **A public tool API** so the desktop app's logic can be scripted locally.
- **A Windows build.** Not planned for now. The Tauri shell compiles on Windows,
  but a published build needs CI minutes, a code-signing certificate and regular
  testing we do not have yet. Linux shipped in 0.1.15.

## Not planned

Being clear about these saves everyone time:

- **Cloud sync and shared/team workspaces.** These were removed in 0.1.13 along
  with the account layer, and are not coming back in a form that requires an
  account or a server. Local workspaces stay.
- **A web version of the tools.** mydevtools.tech documents the app and hosts the
  download; the tools run on your machine. Running them in a browser tab would
  undo the reason the project exists.
- **Paid tiers, usage limits, or upsells.**
- **Ads or data harvesting.** There is no analytics in the app beyond the
  opt-in, anonymous, off-by-default usage events described in
  [SECURITY.md](SECURITY.md).

---

## Helping

The fastest way to move something up this list:

- **Open an issue** describing the problem, not just the fix you have in mind.
- **Pick up a [good first issue](https://github.com/itsmeakhil/mydevtools/labels/good%20first%20issue)**, or an unstarted item in the [phase plan](docs/roadmap/PLAN.md).
- **Improve a translation** — 27 locales, and native speakers always beat a sync script.
- **Test on Linux** and report what breaks. The Linux build is new as of 0.1.15
  and has seen far less use than macOS.

See [CONTRIBUTING.md](CONTRIBUTING.md) to get set up.
