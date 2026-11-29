# BYB! v0.7 — Update Notes

## 1.0.1 — server and operations (November 2026 review)

What changes for a household:

- **Restarts never stop on the household's own data.** A file already in
  cents that fails a check (for example an income whose envelope fills exceed
  it) is now logged as `WARNING:` and the server starts. Before, it refused to
  start and TrueNAS restarted it in a loop.
- **Saves are checked properly.** Every field of every record is checked before
  it is written, so a save can no longer write something the next restart
  objects to. Records already stored and not edited are left alone.
- **Large households can keep saving** up to about 50,000 transactions (20 MB).
  A save that is too large, or not valid JSON, gets a clear message instead of
  "Internal server error".
- **Sign-ins last 30 days** and are extended while the app is used (was 72
  hours from sign-in). `BYB_SESSION_TTL_HOURS` still sets the lifetime.
- **First-run setup.** A new install asks for the owner's password on its own
  screen; signing in on a new install no longer sets it.
- **Temporary passwords** look like `k7mq-x4rt-9bnw`, must be replaced at first
  sign-in, and expire unused after 7 days.
- **The owner can be recovered** with `node reset-owner.js` in the container.
  See BACKUP.md → Owner recovery.
- **Currency, locale and time zone** are household settings (defaults AUD,
  en-AU, Australia/Melbourne, so nothing changes for existing households). The
  server's "today" follows the household's time zone.

Operations:

- `GET /api/health` returns the version. CI refuses to publish a version
  that already exists, so bump `package.json` for every release.
- `BYB_API_KEY`: at least 24 characters is recommended. A shorter key keeps
  working; the server logs a warning and the owner sees a reminder in Settings.
- New `BYB_TRUST_PROXY` for installs behind a reverse proxy.
- `sessions.json` now stores a hash of each token. Existing sign-ins are
  converted on first start, so nobody is signed out.
- Content Security Policy no longer allows inline scripts.
- Production dependency advisories fixed (`npm audit fix`); React and ExcelJS
  are no longer installed in the runtime image.
- `docker-compose.yml` runs as user 568, read-only, with no capabilities.
  Chown the data folder to 568:568 before switching an existing compose
  install. The image has a health check.

Rolling back to 1.0.0 after this update: everyone signs in again (the old
server cannot read hashed sessions), and any account holding an unused
temporary password must be given a new one by an admin. Budget data is
unchanged in shape apart from an optional `settings` object, which 1.0.0
ignores and drops at the first save, so the household falls back to AUD and
Melbourne time. Fill records (`transfers` entries with `kind: "fill"`) are kept
by 1.0.0 but shown as ordinary transfers.

## Earlier production upgrade

- Monetary values are migrated once from decimal dollars to exact integer
  cents (`moneyScale: 100`) before the server accepts requests.
- The original file is retained as a hash-named pre-cents recovery copy and
  the migration is atomic, validated, idempotent, and available in dry-run
  mode with `npm run money:dry-run -- <budget.json>`.
- Forms reject more than two decimal places; XLSX imports round to the nearest
  cent and report that rounding. XLSX exports and external integrations remain
  dollar-valued.
- Concurrent-save conflicts retain the losing person's unsaved screen and
  require an explicit discard-and-reload choice; no stale snapshot is retried.
- Date-filtered transactions now show the exact total spent at the top.
- Reports now show one user-selected category bar chart at a time (Groceries by
  default), and the distribution pie supports either one month or any custom
  From/To period.
- Transaction descriptions offer tappable suggestions from the household's own
  prior entries; no external prediction service is used.

The v0.7 notes below describe the earlier release. The current upgrade changes
`budget.json` money values to cents on first server start and retains the exact
pre-cents file for recovery. `passwords.json` and `sessions.json` are unchanged.

## How to apply the update

```bash
cd "Budget App"
npm install        # no new dependencies, but refreshes the lockfile
npm start          # Vite dev server + API server
```

For production / TrueNAS:

```bash
npm run build
npm run server     # serves the built app + API on :3001
```

or use Docker (see README → Deployment).

**Existing users keep their data.** Logins, passwords, balances, transactions
and history are preserved. Each user may see the welcome screen
at most once more (on devices that had never dismissed it); after that the
"seen" flag is stored on their account, not the browser.

## What changed

### Fixes
- **Welcome screen repeating** — the flag was stored per-browser and was
  wiped every time a session expired. It now lives on the user record
  server-side and follows the account across devices.
- **Income allocation drift** — editing or deleting an income transaction
  that had been allocated to an envelope now reverses the envelope effect
  correctly. Allocations are stored on the transaction (`allocations` array).
- **Concurrent saves** — the server now versions the data file. If two
  family members save at once, the second save is rejected and that client
  reloads the latest data instead of silently overwriting it.

### New
- **Unified Add Income flow** (Dashboard + Transactions): pick an income
  stream or create a new one inline, enter the amount (with a "Stay
  Consistent" shortcut from recurring rules), then choose where it goes —
  Unallocated, a full envelope fill, or specific envelopes with splits.
- **Reconcile logging** — every reconcile records who ran it, when, how much
  was pooled, topped up and returned. History shows in Reports.
- **n8n integration** — `GET /api/integrations/summary` returns a full
  budget summary (balances, month totals, upcoming bills, net worth, last
  reconcile) authenticated by `BYB_API_KEY`. Optionally, set
  `BYB_WEBHOOK_URL` to receive a POST whenever someone reconciles.
- **Gestures** — swipe left/right anywhere to move between tabs. Long-press
  an envelope for quick actions (fill, view transactions, edit). Long-press
  the + button on Transactions to choose income/expense/transfer. Envelope
  reordering now starts from the drag handle.
- **PWA** — service worker added; install the app to your phone's home
  screen from your TrueNAS address and it loads instantly.

### Polish
- Proper SVG icon set replaces emoji and PNG nav icons.
- Animated view transitions, panel slide-ins, number ticks on balances,
  button/input hover and focus states, styled scrollbars, skeleton loading
  screen instead of "Loading…".
- All `window.confirm` popups replaced with styled confirmation dialogs.
- The month selector in the header now also drives the Reports view, and
  Report category rows click through to filtered transactions.
- Codebase restructured from one 3,000-line file into `lib/`, `hooks/`,
  `components/`, `views/`, `styles/` modules. Tests rewritten to match.

## Data model additions (all backward compatible)

| Field | Where | Default |
|---|---|---|
| `hasSeenWelcome` | user record | absent → welcome shows once |
| `allocations` | income transactions | absent → treated as `[]` |
| `reconcileLog` | top level | absent → `[]` |
| `dataVersion` | top level | absent → `0` |
