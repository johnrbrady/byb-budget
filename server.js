import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import bcrypt from "bcryptjs";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { MONEY_SCALE, MONEY_SCALE_HEADER, assertCentsDocument, centsToDollars, reconcileEntryToDollars, toCentsDocument, toDollarsDocument, unexpectedNumericPaths } from "./money-schema.js";
import { migrateMoneyFile, publicInspection } from "./money-file.js";

// ── Config via env vars (with sensible defaults) ────────────────────────────
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.BYB_DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "budget.json");
const PASSWORDS_FILE = path.join(DATA_DIR, "passwords.json");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
const MIN_PASSWORD_LENGTH = 8;
// bcrypt reads only the first 72 bytes of a password. Anything after that is
// silently ignored, so a longer password would be weaker than it looks. New
// passwords are refused past 72 bytes instead; logins still accept up to 200
// characters so a password set before this limit keeps working.
const MAX_PASSWORD_BYTES = 72;
const MAX_LOGIN_PASSWORD_LENGTH = 200;

function boundedInteger(name, fallback, min, max) {
  const raw = process.env[name] ?? String(fallback);
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be an integer from ${min} to ${max}`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}`);
  }
  return value;
}

const PORT = boundedInteger("BYB_PORT", 3001, 1, 65_535);
// 30 days, extended while in use (see authenticate). A phone app that asks for
// the password twice a week gets its password written down; one that signs a
// household out only after a month of not opening it does not.
const SESSION_TTL_HOURS = boundedInteger("BYB_SESSION_TTL_HOURS", 720, 1, 8_760);
const SESSION_TTL_MS = SESSION_TTL_HOURS * 3600_000;
// A sliding session is written back at most this often, so an active phone
// does not rewrite sessions.json on every request.
const SESSION_RENEW_INTERVAL_MS = 3600_000;
const BCRYPT_ROUNDS = boundedInteger("BYB_BCRYPT_ROUNDS", 12, process.env.NODE_ENV === "test" ? 4 : 10, 15);
// Number of reverse proxies in front of the server. 0 (the default) means
// clients connect directly, which is how most TrueNAS installs run; the
// X-Forwarded-For header is then ignored, as it must be when anyone can send it.
const TRUST_PROXY = boundedInteger("BYB_TRUST_PROXY", 0, 0, 10);
// Integrations (both optional — features are disabled when unset)
const API_KEY = process.env.BYB_API_KEY || "";          // read-only summary endpoint for n8n etc.
const WEBHOOK_URL = process.env.BYB_WEBHOOK_URL || ""; // outbound POST on reconcile events
// Recommended, not required. A short key is easier to guess through the
// integrations endpoint, but refusing to start would take down households
// that set a short key before this release (John's ruling, DEC-028). The
// server warns at startup and the owner sees a reminder in Settings.
const RECOMMENDED_API_KEY_LENGTH = 24;
const API_KEY_SHORT = Boolean(API_KEY) && API_KEY.length < RECOMMENDED_API_KEY_LENGTH;
if (API_KEY_SHORT) {
  console.warn(
    `Warning: BYB_API_KEY is shorter than the recommended ${RECOMMENDED_API_KEY_LENGTH} characters. ` +
    "It still works. Change it when convenient (try: openssl rand -hex 32)."
  );
}

// The release version is reported by /api/health so anyone can tell which
// build an install is running. package.json is copied into the production
// image beside server.js (see Dockerfile).
const APP_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8")).version || "unknown";
  } catch {
    return "unknown";
  }
})();

// ── Household settings ──────────────────────────────────────────────────────
// Currency, locale and time zone belong to the household, not the device: two
// phones in one house must agree on what "today" is and which month an
// expense lands in. A file without `settings` gets these, which is exactly how
// every household behaved before settings existed.
const DEFAULT_SETTINGS = Object.freeze({ currency: "AUD", locale: "en-AU", timeZone: "Australia/Melbourne" });
// The currencies the app offers. Storage is integer hundredths for all of them
// (for JPY the client only accepts whole yen), so this list is a product
// decision rather than something Intl can answer.
const ALLOWED_CURRENCIES = ["USD", "EUR", "JPY", "GBP", "CNY", "AUD", "CAD"];
const SETTING_KEYS = ["currency", "locale", "timeZone"];

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

// Returns { settings } with canonical values, or { error }. Every value is tried
// in Intl, which is the code that will actually have to format with it.
function parseSettings(input) {
  if (!isPlainObject(input)) return { error: "settings must be an object" };
  const settings = {};
  for (const [key, value] of Object.entries(input)) {
    if (!SETTING_KEYS.includes(key)) return { error: `settings.${key} is not a known setting` };
    if (typeof value !== "string" || value.length === 0 || value.length > 100) return { error: `settings.${key} must be text` };
    if (key === "currency") {
      if (!ALLOWED_CURRENCIES.includes(value)) return { error: `settings.currency must be one of ${ALLOWED_CURRENCIES.join(", ")}` };
      settings.currency = value;
    } else if (key === "locale") {
      let canonical;
      try { [canonical] = Intl.getCanonicalLocales(value); } catch { return { error: "settings.locale is not a valid locale" }; }
      if (!canonical || Intl.NumberFormat.supportedLocalesOf(canonical).length === 0 || Intl.DateTimeFormat.supportedLocalesOf(canonical).length === 0) {
        return { error: "settings.locale is not a supported locale" };
      }
      settings.locale = canonical;
    } else {
      try {
        settings.timeZone = new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone;
      } catch {
        return { error: "settings.timeZone is not a valid time zone" };
      }
    }
  }
  return { settings };
}

// What the server actually uses: stored values that are still valid, defaults
// for the rest. A bad stored value falls back rather than failing a request.
function effectiveSettings(data) {
  const result = { ...DEFAULT_SETTINGS };
  if (isPlainObject(data?.settings)) {
    for (const key of SETTING_KEYS) {
      if (data.settings[key] === undefined) continue;
      const parsed = parseSettings({ [key]: data.settings[key] });
      if (!parsed.error) result[key] = parsed.settings[key];
    }
  }
  return result;
}

// ── Household calendar dates ────────────────────────────────────────────────
// Dates in this app are the household's local calendar dates. This container
// ships without TZ set, so Node resolves to UTC and a plain toISOString() would
// report yesterday's date — and yesterday's month, on the 1st — for much of the
// day east of Greenwich. Intl carries the daylight-saving rules, so they are
// handled rather than approximated with a fixed offset.
//
// This mirrors todayISO() in src/lib/utils.js, which reads the same
// `settings.timeZone`. It is duplicated rather than imported because the
// production image copies only server.js and dist/ (see Dockerfile) — src/ is
// not there to import from. Keep the two in step.
const dateFormatters = new Map();
function todayISO(timeZone = DEFAULT_SETTINGS.timeZone) {
  if (!dateFormatters.has(timeZone)) {
    dateFormatters.set(timeZone, new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }));
  }
  return dateFormatters.get(timeZone).format(new Date());
}
// Day counting on a date-only value, so UTC arithmetic is exactly right here.
function addDays(iso, days) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const app = express();
// `trust proxy` decides which address the rate limiters see. With a proxy in
// front and this left off, every household member shares the proxy's address
// and one person's typos lock out everyone.
app.set("trust proxy", TRUST_PROXY > 0 ? TRUST_PROXY : false);

// ── Security headers ────────────────────────────────────────────────────────
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // This server only ever serves the built app, whose index.html loads one
        // module script by URL and has no inline script. The Vite dev server
        // serves its own pages and does not pass through this policy.
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],     // inline styles used throughout
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null, // must be null to remove — app runs on plain HTTP
      },
    },
    crossOriginEmbedderPolicy: false, // allow loading local assets
    strictTransportSecurity: false,   // no HSTS — HTTPS is handled upstream (Tailscale/reverse proxy)
    crossOriginOpenerPolicy: false,   // avoid COOP issues on plain HTTP
  })
);

// Financial and authentication responses must never be stored by a browser or
// intermediary cache. Static application assets are served outside /api/ and
// retain their normal cache behaviour.
app.use("/api/", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  res.set("Pragma", "no-cache");
  next();
});

// ── Rate limiting ───────────────────────────────────────────────────────────
// Successful sign-ins are not counted: the limit exists to slow guessing, and
// a household signing in on several devices is not guessing.
const loginLimiter = rateLimit({
  windowMs: 15 * 60_000, // 15 minutes
  max: 15,               // 15 failed attempts per window per IP
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts — try again in 15 minutes" },
});

const apiLimiter = rateLimit({
  windowMs: 60_000,   // 1 minute
  max: 120,           // 120 requests/min per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Rate limit exceeded — slow down" },
});

// Counted before the body is parsed, so a flood of large or malformed bodies is
// limited like any other request.
app.use("/api/", apiLimiter);

// ── Body parsers with size limits ───────────────────────────────────────────
// Every change saves the whole budget, so /api/data needs room for the
// 50,000-transaction cap the validator allows (about 300 bytes each). Nothing
// else takes more than a few fields, and a small limit keeps unauthenticated
// routes cheap to reject.
const DATA_BODY_LIMIT = "20mb";
const jsonForData = express.json({ limit: DATA_BODY_LIMIT });
const jsonForOthers = express.json({ limit: "100kb" });
app.use((req, res, next) => (req.path === "/api/data" ? jsonForData : jsonForOthers)(req, res, next));

// ── Strict, atomic JSON storage ──────────────────────────────────────────────
function readJSON(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    throw new Error(`Could not read ${path.basename(file)}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${path.basename(file)} must contain a JSON object`);
  }
  return parsed;
}

function writeJSON(file, data) {
  const temporary = `${file}.${process.pid}-${randomBytes(6).toString("hex")}.tmp`;
  const bytes = Buffer.from(JSON.stringify(data, null, 2));
  let fd;
  try {
    fd = fs.openSync(temporary, "wx", 0o600);
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temporary, file);
    try { fs.chmodSync(file, 0o600); } catch {}
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    try { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); } catch {}
    throw error;
  }
}

// ── Cached view of the budget file ──────────────────────────────────────────
// Signing in, checking a role and polling for a newer version need the user
// list, settings and dataVersion — not the whole ledger. Parsing a budget of
// several megabytes on every request is what made each call cost a full read.
// The cache is keyed on the file's identity, size and modification time, so a
// file changed by anything (this process, a restore, a hand edit) is re-read.
let budgetCache = null;

function budgetStatKey() {
  const stat = fs.statSync(DATA_FILE);
  return `${stat.ino}:${stat.size}:${stat.mtimeMs}`;
}

function cacheBudget(data, key) {
  budgetCache = {
    key,
    users: Array.isArray(data.users) ? data.users : [],
    settings: effectiveSettings(data),
    dataVersion: Number.isSafeInteger(data.dataVersion) ? data.dataVersion : 0,
  };
  return budgetCache;
}

function budgetMeta() {
  const key = budgetStatKey();
  if (budgetCache && budgetCache.key === key) return budgetCache;
  return cacheBudget(readJSON(DATA_FILE), key);
}

function writeBudget(data) {
  writeJSON(DATA_FILE, data);
  cacheBudget(data, budgetStatKey());
}

// ── Ensure data directory and files exist ───────────────────────────────────
// Owner-only: the folder holds password hashes and session records. Only a
// folder this process creates is given the mode; an existing one is left as
// the administrator set it up.
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
// A new install's budget: one owner with no password yet, nothing else. Also
// what the household goes back to when its owner deletes their account.
function freshBudget(dataVersion = 0) {
  return {
    transactions: [],
    categories: [],
    recurring: [],
    users: [{ id: "u-user1", name: "User 1", role: "owner", colour: "#7FB069" }],
    assets: [],
    transfers: [],
    reconcileLog: [],
    budgetHistory: [],
    unallocatedBalance: 0,
    moneyScale: MONEY_SCALE,
    dataVersion,
  };
}
if (!fs.existsSync(DATA_FILE)) writeJSON(DATA_FILE, freshBudget());
if (!fs.existsSync(PASSWORDS_FILE)) writeJSON(PASSWORDS_FILE, {});
if (!fs.existsSync(SESSIONS_FILE)) writeJSON(SESSIONS_FILE, {});

// Money is migrated before the first request can be served. The migration is
// explicit-path, idempotent, atomic, and leaves a sibling pre-cents recovery
// file. A stale pre-migration tab is forced through the normal dataVersion 409
// path and receives a dollar-compatible document on its next legacy GET.
//
// A file already in cents is never refused here: its problems come back as
// warnings, are logged, and the server starts (see money-file.js).
const moneyMigration = migrateMoneyFile(DATA_FILE);
console.log("Money schema:", JSON.stringify(publicInspection({ ...moneyMigration, warnings: undefined })));
for (const warning of moneyMigration.warnings || []) console.warn(`WARNING: ${warning}`);

// ── Session storage ─────────────────────────────────────────────────────────
// sessions.json stores a SHA-256 of each bearer token, never the token. Anyone
// who can read the file — a backup taken by hand, a shared dataset — then holds
// nothing they can sign in with. Tokens are 32 random bytes, so an unsalted
// hash is enough: there is nothing to brute-force.
const hashToken = (token) => createHash("sha256").update(token).digest("hex");

// Records written before hashing are keyed by the plain token. They are
// re-keyed once at startup, so nobody is signed out by the update. The
// `hashed` marker is what tells the two apart: a plain token and a hash are
// both 64 hex characters.
function migrateSessionStore() {
  const sessions = readJSON(SESSIONS_FILE);
  const next = {};
  let changed = false;
  for (const [key, session] of Object.entries(sessions)) {
    if (isPlainObject(session) && session.hashed === true) {
      next[key] = session;
    } else if (isPlainObject(session)) {
      next[hashToken(key)] = { ...session, hashed: true };
      changed = true;
    } else {
      changed = true; // legacy string records have no expiry: drop them
    }
  }
  if (changed) writeJSON(SESSIONS_FILE, next);
}
migrateSessionStore();

function cleanExpiredSessions() {
  const sessions = readJSON(SESSIONS_FILE);
  const now = Date.now();
  let changed = false;
  for (const key of Object.keys(sessions)) {
    const session = sessions[key];
    const valid = isPlainObject(session) && session.hashed === true &&
      typeof session.userId === "string" && session.userId.length > 0 &&
      Number.isSafeInteger(session.createdAt) && Number.isSafeInteger(session.expiresAt) &&
      (session.renewedAt === undefined || Number.isSafeInteger(session.renewedAt)) &&
      session.expiresAt > now;
    if (!valid) {
      delete sessions[key];
      changed = true;
    }
  }
  if (changed) writeJSON(SESSIONS_FILE, sessions);
  return sessions;
}

function createSession(userId) {
  const token = randomBytes(32).toString("hex");
  const sessions = readJSON(SESSIONS_FILE);
  const now = Date.now();
  sessions[hashToken(token)] = { userId, createdAt: now, expiresAt: now + SESSION_TTL_MS, hashed: true };
  writeJSON(SESSIONS_FILE, sessions);
  return token;
}

function revokeUserSessions(userId, exceptToken = null) {
  const sessions = readJSON(SESSIONS_FILE);
  const keep = exceptToken ? hashToken(exceptToken) : null;
  let changed = false;
  for (const [key, session] of Object.entries(sessions)) {
    if (key !== keep && isPlainObject(session) && session.userId === userId) {
      delete sessions[key];
      changed = true;
    }
  }
  if (changed) writeJSON(SESSIONS_FILE, sessions);
}

// ── Credentials ─────────────────────────────────────────────────────────────
// passwords.json maps a user id to either a bcrypt hash (a password the user
// chose) or { hash, mustChange: true, issuedAt } (a temporary password an admin
// or reset-owner.js issued). Chosen passwords stay plain strings so the file
// keeps the shape every earlier release and the backup scripts expect.
const TEMPORARY_PASSWORD_TTL_MS = 7 * 24 * 3600_000;
// No 0/o, 1/l/i: a temporary password is read off one screen and typed into a
// phone, often by someone else.
const TEMPORARY_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

function credentialOf(passwords, userId) {
  const entry = passwords[userId];
  if (typeof entry === "string" && entry) return { hash: entry, temporary: false, issuedAt: 0 };
  if (isPlainObject(entry) && typeof entry.hash === "string" && entry.hash) {
    return { hash: entry.hash, temporary: entry.mustChange === true, issuedAt: Number.isSafeInteger(entry.issuedAt) ? entry.issuedAt : 0 };
  }
  return null;
}

// Twelve characters in three groups (k7mq-x4rt-9bnw): about 59 bits, and short
// enough to type. The hash covers the twelve characters only, and a typed
// temporary password is normalised the same way, so dashes, spaces and a
// phone's automatic capital letter do not matter.
function generateTemporaryPassword() {
  const chars = Array.from({ length: 12 }, () => TEMPORARY_ALPHABET[randomInt(TEMPORARY_ALPHABET.length)]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}
const normaliseTemporary = (password) => password.toLowerCase().replace(/[\s-]/g, "");
const temporaryExpired = (credential) => credential.temporary && (credential.issuedAt <= 0 || Date.now() - credential.issuedAt > TEMPORARY_PASSWORD_TTL_MS);

async function hashTemporary(temporaryPassword) {
  return { hash: await bcrypt.hash(normaliseTemporary(temporaryPassword), BCRYPT_ROUNDS), mustChange: true, issuedAt: Date.now() };
}

function verifyPassword(credential, password) {
  return bcrypt.compare(credential.temporary ? normaliseTemporary(password) : password, credential.hash);
}

function newPasswordProblem(password) {
  if (typeof password !== "string" || password.trim().length === 0 || password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    return `Password is too long. Use at most ${MAX_PASSWORD_BYTES} bytes (72 plain letters, fewer with accents or emoji)`;
  }
  return null;
}

// Only the untouched install — one owner, no password anywhere — may be set up
// through /api/auth/setup. Every other missing password fails closed.
function isPristine(users, passwords) {
  return users.length === 1 && users[0].role === "owner" && Object.keys(passwords).length === 0;
}

// ── Per-account backoff ─────────────────────────────────────────────────────
// The IP limiter cannot tell one person from another behind a shared address,
// and it does nothing against guesses spread over many addresses. This slows
// guessing at one account: after 5 wrong passwords in a row it must wait 30
// seconds, doubling with each further miss, capped at an hour. Held in memory:
// a restart clears it, which is acceptable for a delay rather than a lockout.
const ACCOUNT_FREE_FAILURES = 5;
const ACCOUNT_BASE_DELAY_MS = 30_000;
const ACCOUNT_MAX_DELAY_MS = 3600_000;
const accountFailures = new Map();

function accountLockedFor(userId) {
  const record = accountFailures.get(userId);
  if (!record || record.lockedUntil <= Date.now()) return 0;
  return Math.ceil((record.lockedUntil - Date.now()) / 1000);
}

function recordFailedPassword(userId) {
  const record = accountFailures.get(userId) || { failures: 0, lockedUntil: 0 };
  record.failures += 1;
  if (record.failures >= ACCOUNT_FREE_FAILURES) {
    const delay = Math.min(ACCOUNT_MAX_DELAY_MS, ACCOUNT_BASE_DELAY_MS * 2 ** (record.failures - ACCOUNT_FREE_FAILURES));
    record.lockedUntil = Date.now() + delay;
  }
  accountFailures.set(userId, record);
}

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

// ── Auth middleware ─────────────────────────────────────────────────────────
function authenticate({ allowMustChange = false } = {}) {
  return (req, res, next) => {
    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
    if (!token) return res.status(401).json({ error: "Not authenticated" });

    const sessions = cleanExpiredSessions();
    const key = hashToken(token);
    const session = sessions[key];
    if (!session) return res.status(401).json({ error: "Invalid or expired session" });

    const user = budgetMeta().users.find((candidate) => candidate.id === session.userId);
    if (!user) {
      delete sessions[key];
      writeJSON(SESSIONS_FILE, sessions);
      return res.status(401).json({ error: "Invalid or expired session" });
    }

    // Sliding expiry: a session in use is extended once less than half its
    // lifetime is left, and written back at most once an hour.
    const now = Date.now();
    const lastWritten = session.renewedAt || session.createdAt;
    if (session.expiresAt - now < SESSION_TTL_MS / 2 && now - lastWritten >= SESSION_RENEW_INTERVAL_MS) {
      session.expiresAt = now + SESSION_TTL_MS;
      session.renewedAt = now;
      writeJSON(SESSIONS_FILE, sessions);
    }

    // A temporary password is a key handed over by someone else. Until it is
    // replaced the account can do nothing but replace it or sign out.
    if (!allowMustChange) {
      const credential = credentialOf(readJSON(PASSWORDS_FILE), session.userId);
      if (credential?.temporary) {
        return res.status(403).json({ error: "Choose a new password before continuing", mustChangePassword: true });
      }
    }

    req.userId = session.userId;
    req.user = user;
    req.sessionToken = token;
    next();
  };
}

const requireAuth = authenticate();
const requireAuthAllowingMustChange = authenticate({ allowMustChange: true });

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== "owner" && req.user.role !== "admin") {
      return res.status(403).json({ error: "Admin access required" });
    }
    next();
  });
}

// API-key middleware for read-only integration endpoints (n8n etc.).
// Disabled entirely unless BYB_API_KEY is set in the environment. Compared as
// equal-length digests so the comparison takes the same time however much of
// a guess is right.
const API_KEY_DIGEST = createHash("sha256").update(API_KEY).digest();
function requireApiKey(req, res, next) {
  if (!API_KEY) return res.status(403).json({ error: "Integrations disabled — set BYB_API_KEY to enable" });
  const provided = req.headers["x-api-key"] ||
    ((req.headers.authorization || "").startsWith("Bearer ") ? req.headers.authorization.slice(7) : "");
  const providedDigest = createHash("sha256").update(String(provided)).digest();
  if (!timingSafeEqual(providedDigest, API_KEY_DIGEST)) return res.status(401).json({ error: "Invalid API key" });
  next();
}

// ── Input validation helpers ────────────────────────────────────────────────
function isValidString(val, maxLen = 200) {
  return typeof val === "string" && val.trim().length > 0 && val.length <= maxLen;
}

// ── Budget schema ───────────────────────────────────────────────────────────
// What a save may contain, field by field. Startup used to be stricter than
// save, so one bad save (a client bug, or any member with curl) could write a
// file the next restart refused (F-02). This is at least as strict as startup:
// every number is either a known money field or a known non-money count, which
// is the same rule unexpectedNumericPaths applies.
//
// The allowed fields come from what the client writes (BudgetApp.jsx, lib/,
// components/, the CSV/XLSX/JSON importers) and from the test fixtures. Some
// are form scaffolding the client has always saved by accident
// (`allocatedEnvelopeId`, `fromCatId`, `toCatId` on transactions) or retired
// fields still present in older files (`startDate` on recurring rules); they
// are allowed so those households can keep saving.
const ID_MAX = 100;
const TEXT_MAX = 500;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const fail = (path, message) => `${path} ${message}`;
function isRealDate(value) {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

const is = {
  id: (v, p) => typeof v === "string" && v.length >= 1 && v.length <= ID_MAX ? null : fail(p, `must be text of 1 to ${ID_MAX} characters`),
  ref: (v, p) => typeof v === "string" && v.length <= ID_MAX ? null : fail(p, `must be text of up to ${ID_MAX} characters`),
  refOrNull: (v, p) => v === null ? null : is.ref(v, p),
  text: (v, p) => typeof v === "string" && v.length <= TEXT_MAX ? null : fail(p, `must be text of up to ${TEXT_MAX} characters`),
  timestamp: (v, p) => typeof v === "string" && v.length <= ID_MAX ? null : fail(p, "must be a date-time string"),
  date: (v, p) => isRealDate(v) ? null : fail(p, "must be a real date written YYYY-MM-DD"),
  dateOrEmpty: (v, p) => v === "" || isRealDate(v) ? null : fail(p, "must be empty or a real date written YYYY-MM-DD"),
  month: (v, p) => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? null : fail(p, "must be a month written YYYY-MM"),
  bool: (v, p) => typeof v === "boolean" ? null : fail(p, "must be true or false"),
  money: (v, p) => Number.isSafeInteger(v) ? null : fail(p, "must be a whole number of cents"),
  moneyOrNull: (v, p) => v === null ? null : is.money(v, p),
  positiveMoney: (v, p) => Number.isSafeInteger(v) && v > 0 ? null : fail(p, "must be a positive whole number of cents"),
  nonNegativeMoney: (v, p) => Number.isSafeInteger(v) && v >= 0 ? null : fail(p, "must be zero or a positive whole number of cents"),
  count: (v, p) => Number.isSafeInteger(v) && v >= 0 ? null : fail(p, "must be a whole number"),
  percent: (v, p) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100 ? null : fail(p, "must be a number from 0 to 100"),
  number: (v, p) => typeof v === "number" && Number.isFinite(v) ? null : fail(p, "must be a number"),
  dueDay: (v, p) => Number.isSafeInteger(v) && v >= 1 && v <= 31 ? null : fail(p, "must be a day of the month from 1 to 31"),
  colour: (v, p) => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? null : fail(p, "must be a colour written #RRGGBB"),
  oneOf: (...values) => (v, p) => values.includes(v) ? null : fail(p, `must be one of: ${values.join(", ")}`),
  anyObject: (v, p) => isPlainObject(v) ? null : fail(p, "must be an object"),
};

function record(fields, required = [], extra = null) {
  return (value, path) => {
    if (!isPlainObject(value)) return fail(path, "must be an object");
    for (const key of required) {
      if (value[key] === undefined || value[key] === null) return fail(`${path}.${key}`, "is required");
    }
    for (const [key, item] of Object.entries(value)) {
      const check = fields[key];
      if (!check) return fail(`${path}.${key}`, "is not a known field");
      const error = check(item, `${path}.${key}`);
      if (error) return error;
    }
    return extra ? extra(value, path) : null;
  };
}

function listOf(item, max) {
  return (value, path) => {
    if (!Array.isArray(value)) return fail(path, "must be an array");
    if (value.length > max) return fail(path, `has too many entries (max ${max.toLocaleString("en-AU")})`);
    for (let index = 0; index < value.length; index++) {
      const error = item(value[index], `${path}[${index}]`);
      if (error) return error;
    }
    return null;
  };
}

// `{ catId, before, amount, after }`: one envelope's change in a reconcile or
// an adjustment.
const movement = record({ catId: is.id, before: is.money, amount: is.money, after: is.money }, ["catId", "before", "amount", "after"]);

const SCHEMA = {
  transactions: {
    label: "transactions",
    max: 50_000,
    item: record({
      id: is.id,
      date: is.date,
      amount: is.positiveMoney,
      type: is.oneOf("income", "expense"),
      categoryId: is.ref,
      description: is.text,
      isRecurring: is.bool,
      recurringId: is.refOrNull,
      allocations: listOf(record({ catId: is.id, amount: is.positiveMoney }, ["catId", "amount"]), 500),
      addedBy: is.refOrNull,
      createdAt: is.timestamp,
      imported: is.bool,
      allocatedEnvelopeId: is.ref,
      fromCatId: is.ref,
      toCatId: is.ref,
    }, ["id", "date", "amount", "type"]),
  },
  categories: {
    label: "categories",
    max: 500,
    item: record({
      id: is.id,
      name: is.text,
      type: is.oneOf("income", "expense"),
      colour: is.colour,
      monthlyBudget: is.moneyOrNull,
      baseAmount: is.money,
      envelopeBalance: is.money,
      isAccumulating: is.bool,
      protected: is.bool,
      suggestedPct: is.percent,
      sortOrder: is.number,
      targetAmount: is.money,
      targetDate: is.dateOrEmpty,
    }, ["id", "name", "type"]),
  },
  recurring: {
    label: "recurring rules",
    max: 1_000,
    item: record({
      id: is.id,
      label: is.text,
      amount: is.positiveMoney,
      type: is.oneOf("income", "expense"),
      categoryId: is.ref,
      frequency: is.oneOf("weekly", "fortnightly", "monthly"),
      nextDueDate: is.date,
      dueDay: is.dueDay,
      addedBy: is.refOrNull,
      startDate: is.dateOrEmpty,
    }, ["id", "amount", "type", "frequency", "nextDueDate"]),
  },
  transfers: {
    label: "transfers",
    max: 20_000,
    // Envelope-to-envelope moves, plus records of fills: money moved from
    // Unallocated into an envelope (`fromId: "unallocated"`, `kind: "fill"`).
    // A fill only ever comes from Unallocated, and only a fill may.
    item: record({
      id: is.id,
      date: is.date,
      fromId: is.id,
      toId: is.id,
      amount: is.positiveMoney,
      description: is.text,
      createdAt: is.timestamp,
      userId: is.refOrNull,
      kind: is.oneOf("fill"),
    }, ["id", "date", "fromId", "toId", "amount"], (value, path) => {
      if (value.kind === "fill" && value.fromId !== "unallocated") return fail(`${path}.fromId`, 'must be "unallocated" for a fill');
      if (value.kind !== "fill" && value.fromId === "unallocated") return fail(`${path}.kind`, 'must be "fill" when money comes from Unallocated');
      if (value.toId === "unallocated") return fail(`${path}.toId`, "must be an envelope");
      if (value.fromId === value.toId) return fail(`${path}.toId`, "must differ from fromId");
      return null;
    }),
  },
  assets: {
    label: "assets",
    max: 500,
    item: record({ id: is.id, name: is.text, value: is.money }, ["id", "name", "value"]),
  },
  reconcileLog: {
    label: "reconcile entries",
    max: 120,
    item: record({
      id: is.id,
      date: is.date,
      at: is.timestamp,
      userId: is.refOrNull,
      pooled: is.money,
      toppedUp: is.count,
      returned: is.money,
      fromUnallocated: is.nonNegativeMoney,
      unallocatedBefore: is.money,
      movements: listOf(movement, 1_000),
      undoneAt: is.timestamp,
      undoneBy: is.refOrNull,
    }, ["id", "date"]),
  },
  adjustments: {
    label: "adjustments",
    max: 120,
    item: record({
      id: is.id,
      date: is.date,
      at: is.timestamp,
      userId: is.refOrNull,
      kind: is.oneOf("opening", "reset", "set-unallocated"),
      before: is.money,
      after: is.money,
      amount: is.money,
      entries: listOf(movement, 1_000),
      unallocated: record({ before: is.money, after: is.money }),
    }, ["id", "date", "kind", "amount"]),
  },
  // The short-lived predecessor of `adjustments`; see validateBudgetData.
  openingBalances: {
    label: "opening balances",
    max: 120,
    item: record({
      id: is.id,
      date: is.dateOrEmpty,
      at: is.timestamp,
      userId: is.refOrNull,
      before: is.money,
      after: is.money,
      amount: is.money,
      total: is.money,
      entries: listOf(record({ catId: is.id, before: is.money, amount: is.money, after: is.money, total: is.money }), 1_000),
      unallocated: record({ before: is.money, after: is.money }),
    }),
  },
  budgetHistory: {
    label: "budget history months",
    max: 120,
    item: record({
      month: is.month,
      categories: listOf(record({
        categoryId: is.id,
        categoryName: is.text,
        baseAmount: is.money,
        targetAmount: is.money,
        targetDate: is.dateOrEmpty,
      }, ["categoryId"]), 500),
    }, ["month"]),
  },
  // Users are server-owned and replaced on every save; the client's copy only
  // has to be the right kind of thing.
  users: { label: "users", max: 100, item: is.anyObject },
};

// `stored` is the file as it is now. An item identical to one already stored
// is not re-judged: a household whose file predates this schema, holding some
// record no current client would write, must still be able to save the rest
// of its budget. Anything new or changed is held to the schema in full.
function validateBudgetData(data, stored = null) {
  if (!isPlainObject(data)) return "Data must be a JSON object";
  // `adjustments` is the record of every deliberate change to the household
  // total that is not a transaction: envelopes opened at setup, all balances
  // reset, unallocated set by hand (see recordAdjustment in BudgetApp.jsx). It
  // is written from the moment the client supports it, so it has to be accepted
  // here or every save after one would be rejected outright. Files written
  // before it exists simply do not carry the key.
  //
  // `openingBalances` was its short-lived predecessor, folded into
  // `adjustments` before it ever reached a deployed instance. Current clients
  // never send it, but it stays accepted so that a client still running the
  // build that wrote it is not met with a 400 on every save.
  const allowed = [...Object.keys(SCHEMA), "unallocatedBalance", "moneyScale", "dataVersion", "settings"];
  for (const key of Object.keys(data)) {
    if (!allowed.includes(key)) return `Unknown field: ${key}`;
  }
  if (data.moneyScale !== MONEY_SCALE) return `moneyScale must be ${MONEY_SCALE}`;
  if (data.unallocatedBalance !== undefined && !Number.isSafeInteger(data.unallocatedBalance)) {
    return "unallocatedBalance must be a whole number of cents";
  }
  if (data.dataVersion !== undefined && !(Number.isSafeInteger(data.dataVersion) && data.dataVersion >= 0)) {
    return "dataVersion must be a whole number";
  }
  if (data.settings !== undefined) {
    const parsed = parseSettings(data.settings);
    if (parsed.error) return parsed.error;
  }
  for (const [key, { label, max, item }] of Object.entries(SCHEMA)) {
    const value = data[key];
    if (value === undefined) continue;
    if (!Array.isArray(value)) return `${key} must be an array`;
    if (value.length > max) return `Too many ${label} (max ${max.toLocaleString("en-AU")})`;
    let known = null; // built only if something fails, so a clean save pays nothing
    for (let index = 0; index < value.length; index++) {
      const error = item(value[index], `${key}[${index}]`);
      if (!error) continue;
      if (!known) known = new Set((Array.isArray(stored?.[key]) ? stored[key] : []).map((entry) => JSON.stringify(entry)));
      if (!known.has(JSON.stringify(value[index]))) return error;
    }
  }
  // The same rule startup applies: a number anywhere that is not a known money
  // field or a known count is a file the server cannot vouch for.
  const unexpected = unexpectedNumericPaths(data);
  if (unexpected.length) return `Unexpected numbers at: ${unexpected.join(", ")}`;
  return null; // valid
}

// ── Reconcile webhook ───────────────────────────────────────────────────────
// The event is built from what was saved, never from what a client posts, so
// no member can push arbitrary JSON into the household's automation. It fires
// when a save puts a new entry at the head of the reconcile log — the client
// reports a reconcile before its debounced save lands, so the stored log is
// only current once that save arrives.
function notifyReconcile(entry, settings) {
  if (!WEBHOOK_URL || !entry) return;
  let payload;
  try {
    payload = { event: "reconcile", entry: reconcileEntryToDollars(entry), currency: settings.currency, at: new Date().toISOString() };
  } catch (error) {
    console.warn("Reconcile webhook skipped:", error.message);
    return;
  }
  fetch(WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000),
  }).catch((error) => console.warn("Reconcile webhook failed:", error.message));
}

// ── Routes ──────────────────────────────────────────────────────────────────

// GET /api/health — deliberately contains no household data. Container health
// checks should use this rather than an endpoint that lists login identities.
// The version says which release is running, nothing about the household.
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, version: APP_VERSION });
});

// GET /api/users — returns only the identities needed by the login picker.
app.get("/api/users", (_req, res) => {
  const users = budgetMeta().users.map((u) => ({ id: u.id, name: u.name, colour: u.colour }));
  res.json({ users });
});

// GET /api/setup-status — whether this install still needs its owner's first
// password. Public, because it is asked before anyone can sign in. The owner
// is named only while setup is pending: that is the account setup claims.
app.get("/api/setup-status", (_req, res) => {
  const { users } = budgetMeta();
  const needsSetup = isPristine(users, readJSON(PASSWORDS_FILE));
  const owner = needsSetup ? users[0] : null;
  res.json({ needsSetup, owner: owner ? { id: owner.id, name: owner.name } : null });
});

// POST /api/auth/setup — first-run setup on a pristine install: the owner's
// password, and optionally their name and the household settings. Replaces the
// old behaviour where the first login on a new install set the password.
app.post("/api/auth/setup", loginLimiter, asyncRoute(async (req, res) => {
  const { userId, password, name, currency, locale, timeZone } = req.body || {};
  if (!isValidString(userId, ID_MAX)) return res.status(400).json({ error: "userId required" });
  const problem = newPasswordProblem(password);
  if (problem) return res.status(400).json({ error: problem });
  if (name !== undefined && !isValidString(name, 50)) return res.status(400).json({ error: "Name required (max 50 chars)" });
  const settingsInput = Object.fromEntries(Object.entries({ currency, locale, timeZone }).filter(([, value]) => value !== undefined));
  const parsedSettings = parseSettings(settingsInput);
  if (parsedSettings.error) return res.status(400).json({ error: parsedSettings.error });

  // Hash first; then check and write with no await in between, so two setups
  // racing cannot both succeed.
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const data = readJSON(DATA_FILE);
  const users = Array.isArray(data.users) ? data.users : [];
  const passwords = readJSON(PASSWORDS_FILE);
  if (!isPristine(users, passwords)) return res.status(409).json({ error: "BYB! is already set up — sign in instead", needsSetup: false });
  if (users[0].id !== userId) return res.status(400).json({ error: "Setup is for the owner account" });

  passwords[userId] = hash;
  writeJSON(PASSWORDS_FILE, passwords);
  const changesBudget = name !== undefined || Object.keys(parsedSettings.settings).length > 0;
  if (changesBudget) {
    if (name !== undefined) data.users = users.map((user) => (user.id === userId ? { ...user, name: name.trim() } : user));
    if (Object.keys(parsedSettings.settings).length > 0) data.settings = { ...effectiveSettings(data), ...parsedSettings.settings };
    data.dataVersion = (Number.isSafeInteger(data.dataVersion) ? data.dataVersion : 0) + 1;
    writeBudget(data);
  }
  const token = createSession(userId);
  res.json({ token, userId, mustChangePassword: false });
}));

// POST /api/auth/login
app.post("/api/auth/login", loginLimiter, asyncRoute(async (req, res) => {
  const { userId, password } = req.body || {};
  if (!isValidString(userId, ID_MAX) || !isValidString(password, MAX_LOGIN_PASSWORD_LENGTH)) {
    return res.status(400).json({ error: "userId and password required" });
  }

  // Verify user exists in budget data
  const users = budgetMeta().users;
  const user = users.find((candidate) => candidate.id === userId);
  if (!user) return res.status(401).json({ error: "Invalid credentials" });

  const lockedFor = accountLockedFor(userId);
  if (lockedFor > 0) {
    res.set("Retry-After", String(lockedFor));
    return res.status(429).json({ error: `Too many wrong passwords for this account — try again in ${lockedFor} seconds`, retryAfter: lockedFor });
  }

  const passwords = readJSON(PASSWORDS_FILE);
  const credential = credentialOf(passwords, userId);
  if (!credential) {
    // A new install is set up through /api/auth/setup, which asks for the
    // password twice. A missing hash on any established account fails closed
    // and must be repaired through the admin reset route or reset-owner.js.
    if (isPristine(users, passwords)) {
      return res.status(409).json({ error: "BYB! needs setting up first", needsSetup: true });
    }
    return res.status(401).json({ error: "Account setup required — ask an admin for a temporary password" });
  }

  const ok = await verifyPassword(credential, password);
  if (!ok) {
    recordFailedPassword(userId);
    return res.status(401).json({ error: "Invalid credentials" });
  }
  accountFailures.delete(userId);

  if (temporaryExpired(credential)) {
    return res.status(401).json({
      error: user.role === "owner"
        ? "This temporary password has expired. Run reset-owner.js again for a new one."
        : "This temporary password has expired. Ask an admin for a new one.",
      temporaryPasswordExpired: true,
    });
  }

  const token = createSession(userId);
  res.json({ token, userId, mustChangePassword: credential.temporary });
}));

// POST /api/auth/logout
app.post("/api/auth/logout", requireAuthAllowingMustChange, (req, res) => {
  const sessions = readJSON(SESSIONS_FILE);
  delete sessions[hashToken(req.sessionToken)];
  writeJSON(SESSIONS_FILE, sessions);
  res.json({ ok: true });
});

// POST /api/auth/update-profile — change own display name
app.post("/api/auth/update-profile", requireAuth, (req, res) => {
  const { name } = req.body || {};
  if (!isValidString(name, 50)) return res.status(400).json({ error: "Name required (max 50 chars)" });
  const data = readJSON(DATA_FILE);
  data.users = (data.users || []).map((u) => (u.id === req.userId ? { ...u, name: name.trim() } : u));
  writeBudget(data);
  res.json({ ok: true, name: name.trim() });
});

// POST /api/auth/delete-account — anyone signed in can delete their own
// account (App Store guideline 5.1.1(v)). The password is asked again so a
// phone left unlocked can't do it.
//   - A member or admin is removed: their sign-in, password and sessions go.
//     What they entered stays in the household's shared budget, which belongs
//     to the household, not to one person.
//   - The owner's account is the household: deleting it erases this server's
//     budget, every person, password and session, and leaves a new install
//     ready to be set up again.
app.post("/api/auth/delete-account", loginLimiter, requireAuth, asyncRoute(async (req, res) => {
  const { password } = req.body || {};
  if (!isValidString(password, MAX_LOGIN_PASSWORD_LENGTH)) return res.status(400).json({ error: "Enter your password to delete your account" });
  // The same per-account back-off as sign-in, so a stolen session can't
  // spread password guesses across addresses to get past the IP limit.
  const lockedFor = accountLockedFor(req.userId);
  if (lockedFor > 0) {
    res.set("Retry-After", String(lockedFor));
    return res.status(429).json({ error: `Too many wrong passwords for this account. Try again in ${lockedFor} seconds.`, retryAfter: lockedFor });
  }
  const credential = credentialOf(readJSON(PASSWORDS_FILE), req.userId);
  if (!credential || !(await verifyPassword(credential, password))) {
    recordFailedPassword(req.userId);
    return res.status(401).json({ error: "That password isn't right" });
  }
  accountFailures.delete(req.userId);

  const data = readJSON(DATA_FILE);
  const user = (data.users || []).find((candidate) => candidate.id === req.userId);
  if (!user) return res.status(404).json({ error: "Account not found" });

  if (user.role === "owner") {
    // Sessions first, so nobody stays signed in to a household being erased;
    // then passwords; then the budget. Any later failure leaves the install
    // closed to sign-ins rather than open.
    writeJSON(SESSIONS_FILE, {});
    writeJSON(PASSWORDS_FILE, {});
    const version = (Number.isSafeInteger(data.dataVersion) ? data.dataVersion : 0) + 1;
    writeBudget(freshBudget(version));
    accountFailures.clear();
    return res.json({ ok: true, householdErased: true });
  }

  // Password first: if the budget write then fails, the account is left
  // without a password, which fails closed.
  const passwords = readJSON(PASSWORDS_FILE);
  delete passwords[req.userId];
  writeJSON(PASSWORDS_FILE, passwords);
  revokeUserSessions(req.userId);
  data.users = data.users.filter((candidate) => candidate.id !== req.userId);
  data.dataVersion = (Number.isSafeInteger(data.dataVersion) ? data.dataVersion : 0) + 1;
  writeBudget(data);
  res.json({ ok: true, householdErased: false });
}));

// POST /api/auth/welcome-seen — persist that this user has seen the welcome
// message. Stored on the user record so it follows the account across
// devices and survives session expiry (the old localStorage flag did not).
app.post("/api/auth/welcome-seen", requireAuth, (req, res) => {
  const data = readJSON(DATA_FILE);
  data.users = (data.users || []).map((u) => (u.id === req.userId ? { ...u, hasSeenWelcome: true } : u));
  writeBudget(data);
  res.json({ ok: true });
});

// POST /api/admin/add-user — admin adds a new user and receives the generated
// temporary credential exactly once in this response. The new user must
// replace it at first sign-in, and it expires unused after 7 days.
app.post("/api/admin/add-user", requireAdmin, asyncRoute(async (req, res) => {
  const { name, role, colour } = req.body || {};
  if (!isValidString(name, 50)) return res.status(400).json({ error: "Name required (max 50 chars)" });
  const data = readJSON(DATA_FILE);

  // Prevent duplicate names
  const trimmed = name.trim();
  if ((data.users || []).some((u) => u.name.toLowerCase() === trimmed.toLowerCase())) {
    return res.status(400).json({ error: "A user with that name already exists" });
  }

  const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const id = `u-${slug}-${randomBytes(3).toString("hex")}`;
  const validColour = typeof colour === "string" && /^#[0-9a-fA-F]{6}$/.test(colour) ? colour : "#7FB069";
  const newUser = { id, name: trimmed, role: role === "admin" ? "admin" : "member", colour: validColour };
  const temporaryPassword = generateTemporaryPassword();
  const credential = await hashTemporary(temporaryPassword);

  // The household may have been erased while hashing (the owner deleted
  // their account). The admin who asked then no longer has an account, and
  // this user must not be written into the fresh install.
  if (!credentialOf(readJSON(PASSWORDS_FILE), req.userId)) {
    return res.status(401).json({ error: "Your account no longer exists on this server" });
  }

  // Re-read after the asynchronous hash to avoid overwriting an intervening
  // user-management change. Writing the credential first is fail-closed: if
  // the budget write fails, no login-picker identity is exposed without a hash.
  const latestData = readJSON(DATA_FILE);
  if ((latestData.users || []).some((u) => u.name.toLowerCase() === trimmed.toLowerCase())) {
    return res.status(400).json({ error: "A user with that name already exists" });
  }
  const passwords = readJSON(PASSWORDS_FILE);
  passwords[id] = credential;
  writeJSON(PASSWORDS_FILE, passwords);
  latestData.users = [...(latestData.users || []), newUser];
  writeBudget(latestData);
  res.json({ ok: true, user: newUser, temporaryPassword });
}));

// POST /api/admin/reset-password — owner/admin recovery for an established
// non-owner account. Resetting also invalidates every active target session.
// The owner is recovered from the container shell with reset-owner.js.
app.post("/api/admin/reset-password", requireAdmin, asyncRoute(async (req, res) => {
  const { targetUserId } = req.body || {};
  if (!isValidString(targetUserId, ID_MAX)) {
    return res.status(400).json({ error: "targetUserId required" });
  }
  const checkTarget = () => {
    const target = budgetMeta().users.find((user) => user.id === targetUserId);
    if (!target) return { status: 404, error: "User not found" };
    if (target.role === "owner") return { status: 403, error: "The owner must change their own password" };
    return null;
  };
  const refused = checkTarget();
  if (refused) return res.status(refused.status).json({ error: refused.error });

  // Hash first, then re-check and read-modify-write with no await in between,
  // so a password change landing during the hash is never overwritten.
  const temporaryPassword = generateTemporaryPassword();
  const credential = await hashTemporary(temporaryPassword);
  const refusedLater = checkTarget();
  if (refusedLater) return res.status(refusedLater.status).json({ error: refusedLater.error });
  const passwords = readJSON(PASSWORDS_FILE);
  passwords[targetUserId] = credential;
  // Revoke first: if the password write then fails, the reset reports failure
  // and at worst signs the target out; it never changes a credential while
  // leaving old sessions active.
  revokeUserSessions(targetUserId);
  writeJSON(PASSWORDS_FILE, passwords);
  accountFailures.delete(targetUserId);
  res.json({ ok: true, temporaryPassword });
}));

// POST /api/admin/set-role — admin changes another user's role
app.post("/api/admin/set-role", requireAdmin, (req, res) => {
  const { targetUserId, role } = req.body || {};
  if (!isValidString(targetUserId, ID_MAX) || !isValidString(role, 20)) {
    return res.status(400).json({ error: "targetUserId and role required" });
  }
  const validRoles = ["member", "admin"];
  if (!validRoles.includes(role)) return res.status(400).json({ error: "Role must be member or admin" });

  const data = readJSON(DATA_FILE);
  // Prevent demoting the owner
  const target = (data.users || []).find((u) => u.id === targetUserId);
  if (!target) return res.status(404).json({ error: "User not found" });
  if (target.role === "owner") return res.status(403).json({ error: "Cannot change owner role" });

  data.users = (data.users || []).map((u) => (u.id === targetUserId ? { ...u, role } : u));
  writeBudget(data);
  res.json({ ok: true });
});

// POST /api/admin/settings — owner/admin changes the household's currency,
// locale or time zone. Saved like any other change: dataVersion moves on, so
// every open client reloads rather than saving over it with the old values.
// GET /api/admin/notices — things the owner should know about this install.
// Admin-only: telling the public the API key is short would help a guesser.
app.get("/api/admin/notices", requireAdmin, (_req, res) => {
  res.json({ apiKeyShort: API_KEY_SHORT, recommendedApiKeyLength: RECOMMENDED_API_KEY_LENGTH });
});

app.post("/api/admin/settings", requireAdmin, (req, res) => {
  const body = req.body || {};
  if (!isPlainObject(body) || Object.keys(body).length === 0) {
    return res.status(400).json({ error: "Send at least one of currency, locale, timeZone" });
  }
  const parsed = parseSettings(body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const data = readJSON(DATA_FILE);
  data.settings = { ...effectiveSettings(data), ...parsed.settings };
  data.dataVersion = (Number.isSafeInteger(data.dataVersion) ? data.dataVersion : 0) + 1;
  writeBudget(data);
  res.json({ ok: true, settings: data.settings, dataVersion: data.dataVersion });
});

// POST /api/auth/set-password (change password while authenticated). Also the
// only way out of a temporary password, so it is open to a must-change account.
app.post("/api/auth/set-password", requireAuthAllowingMustChange, asyncRoute(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const problem = newPasswordProblem(newPassword);
  if (problem) return res.status(400).json({ error: `New ${problem.charAt(0).toLowerCase()}${problem.slice(1)}` });
  const before = credentialOf(readJSON(PASSWORDS_FILE), req.userId);
  if (!before) return res.status(409).json({ error: "Account setup required — ask an admin" });
  const ok = await verifyPassword(before, typeof currentPassword === "string" ? currentPassword : "");
  if (!ok) return res.status(401).json({ error: "Current password is incorrect" });
  if (before.temporary && temporaryExpired(before)) {
    return res.status(401).json({ error: "This temporary password has expired. Ask an admin for a new one.", temporaryPasswordExpired: true });
  }
  const hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  // Read, check and write with no await in between. If the credential changed
  // while we were hashing (an admin reset, a second device), the password that
  // was verified is no longer the current one, so this change must not land.
  const passwords = readJSON(PASSWORDS_FILE);
  const current = credentialOf(passwords, req.userId);
  if (!current || current.hash !== before.hash) {
    return res.status(409).json({ error: "Your password was changed elsewhere — sign in again" });
  }
  passwords[req.userId] = hash;
  revokeUserSessions(req.userId, req.sessionToken);
  writeJSON(PASSWORDS_FILE, passwords);
  res.json({ ok: true });
}));

// GET /api/data/version — the cheap question an open phone asks to find out
// whether someone else has saved since it loaded.
app.get("/api/data/version", requireAuth, (_req, res) => {
  res.json({ dataVersion: budgetMeta().dataVersion });
});

// GET /api/data
app.get("/api/data", requireAuth, (req, res) => {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
    // Migrate-on-read: older data files have no version or reconcile log
    if (typeof data.dataVersion !== "number") data.dataVersion = 0;
    if (!Array.isArray(data.reconcileLog)) data.reconcileLog = [];
    if (!Array.isArray(data.budgetHistory)) data.budgetHistory = [];
    // Always the settings in force, defaults included, so the client never
    // has to know what the defaults are.
    data.settings = effectiveSettings(data);
    const requestedScale = req.headers[MONEY_SCALE_HEADER];
    if (requestedScale === undefined) return res.json(toDollarsDocument(data));
    if (requestedScale !== String(MONEY_SCALE)) return res.status(400).json({ error: "Unsupported money scale" });
    res.json(assertCentsDocument(data));
  } catch {
    res.status(500).json({ error: "Could not read data" });
  }
});

// POST /api/data — with schema validation and optimistic-concurrency guard.
// Clients send back the dataVersion they loaded. If another client has saved
// since, versions no longer match and the write is rejected with 409 so the
// stale client can reload instead of silently overwriting newer data.
app.post("/api/data", requireAuth, (req, res) => {
  let submitted;
  try {
    const requestedScale = req.headers[MONEY_SCALE_HEADER];
    if (requestedScale === undefined) {
      if (req.body?.moneyScale !== undefined) return res.status(400).json({ error: "Money scale header is required when moneyScale is declared" });
      submitted = toCentsDocument(req.body);
    } else if (requestedScale === String(MONEY_SCALE)) {
      submitted = assertCentsDocument(req.body);
    } else {
      return res.status(400).json({ error: "Unsupported money scale" });
    }
  } catch (conversionError) {
    return res.status(400).json({ error: conversionError.message });
  }
  let current;
  try {
    current = readJSON(DATA_FILE);
  } catch {
    return res.status(500).json({ error: "Could not read data" });
  }
  const error = validateBudgetData(submitted, current);
  if (error) return res.status(400).json({ error });
  try {
    const currentVersion = typeof current.dataVersion === "number" ? current.dataVersion : 0;
    const clientVersion = typeof submitted.dataVersion === "number" ? submitted.dataVersion : 0;
    if (clientVersion !== currentVersion) {
      return res.status(409).json({
        error: "Data has changed since you loaded it — reloading latest",
        dataVersion: currentVersion,
      });
    }
    // Identity, authorization and household settings are server-owned. A
    // normal household data save may edit the shared ledger but can never add
    // users, alter roles, or change the currency or time zone; settings change
    // only through /api/admin/settings.
    const next = { ...submitted, users: current.users || [], moneyScale: MONEY_SCALE, dataVersion: currentVersion + 1 };
    if (current.settings !== undefined) next.settings = current.settings;
    else delete next.settings;
    writeBudget(next);
    res.json({ ok: true, dataVersion: next.dataVersion });

    const head = Array.isArray(next.reconcileLog) ? next.reconcileLog[0] : null;
    const previousHead = Array.isArray(current.reconcileLog) ? current.reconcileLog[0] : null;
    if (head?.id && head.id !== previousHead?.id) notifyReconcile(head, effectiveSettings(next));
  } catch {
    if (!res.headersSent) res.status(500).json({ error: "Could not write data" });
  }
});

// ── Integrations ────────────────────────────────────────────────────────────

// GET /api/integrations/summary — read-only budget summary for automation
// tools (n8n daily briefing etc.). Auth: x-api-key header or Bearer token
// matching BYB_API_KEY. Returns 403 until BYB_API_KEY is configured. Shares
// the login limiter: a wrong key is a guess like a wrong password.
app.get("/api/integrations/summary", loginLimiter, requireApiKey, (req, res) => {
  try {
    const data = readJSON(DATA_FILE);
    const settings = effectiveSettings(data);
    const transactions = data.transactions || [];
    const categories = data.categories || [];
    const recurring = data.recurring || [];
    const assets = data.assets || [];
    const reconcileLog = data.reconcileLog || [];

    const now = new Date();
    const today = todayISO(settings.timeZone);
    const month = today.slice(0, 7);
    const inMonth = (t) => (t.date || "").slice(0, 7) === month;
    const monthIncome = transactions.filter((t) => t.type === "income" && inMonth(t)).reduce((s, t) => s + t.amount, 0);
    const monthExpenses = transactions.filter((t) => t.type === "expense" && inMonth(t)).reduce((s, t) => s + t.amount, 0);

    const sevenDays = addDays(today, 7);
    const upcomingBills = recurring
      .filter((r) => r.nextDueDate <= sevenDays)
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))
      .map((r) => ({ label: r.label, amount: centsToDollars(r.amount || 0), type: r.type, dueDate: r.nextDueDate, overdue: r.nextDueDate <= today }));

    const envelopes = categories
      .filter((c) => c.type === "expense")
      .map((c) => ({ name: c.name, balance: c.envelopeBalance || 0, base: c.baseAmount || 0, accumulating: !!c.isAccumulating }));

    const totalInEnvelopes = envelopes.reduce((sum, envelope) => sum + envelope.balance, 0);
    const dollarEnvelopes = envelopes.map((envelope) => ({
      ...envelope,
      balance: centsToDollars(envelope.balance),
      base: centsToDollars(envelope.base),
    }));

    res.json({
      generatedAt: now.toISOString(),
      month,
      // Amounts below are in this currency's major unit (dollars, pounds, yen…).
      currency: settings.currency,
      unallocatedBalance: centsToDollars(data.unallocatedBalance || 0),
      totalInEnvelopes: centsToDollars(totalInEnvelopes),
      monthIncome: centsToDollars(monthIncome),
      monthExpenses: centsToDollars(monthExpenses),
      monthNet: centsToDollars(monthIncome - monthExpenses),
      envelopes: dollarEnvelopes,
      lowEnvelopes: envelopes.filter((e) => e.base > 0 && e.balance * 5 < e.base).map((e) => e.name),
      upcomingBills,
      netWorth: centsToDollars(assets.reduce((s, a) => s + (a.value || 0), 0)),
      lastReconcile: reconcileLog.length > 0 ? reconcileEntryToDollars(reconcileLog[0]) : null,
      transactionCount: transactions.length,
    });
  } catch {
    res.status(500).json({ error: "Could not build summary" });
  }
});

// POST /api/events/reconcile — kept so existing clients get their answer. The
// body is ignored: the webhook is sent from POST /api/data, built from the
// reconcile entry that was actually saved (see notifyReconcile).
app.post("/api/events/reconcile", requireAuth, (_req, res) => {
  res.json({ ok: true, webhook: !!WEBHOOK_URL });
});

// ── Serve production build ──────────────────────────────────────────────────
const DIST_DIR = path.join(__dirname, "dist");
const spaLimiter = rateLimit({
  windowMs: 15 * 60_000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});

// Unknown API paths must stay JSON failures rather than falling through to a
// production SPA document, which can make a broken health check look healthy.
app.use("/api/", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  // SPA fallback — must come after all API routes
  app.get("*", spaLimiter, (req, res) => {
    res.sendFile(path.join(DIST_DIR, "index.html"));
  });
}

// Body-parser failures are the client's fault and say so: a budget too large
// to save is 413 and a body that is not JSON is 400, so the app can show the
// real reason instead of "could not reach the server". Everything else —
// storage and hash failures — stays deliberately generic at the trust
// boundary; logs retain only the non-secret error message for diagnosis.
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error?.type === "entity.too.large") {
    const message = req.path === "/api/data"
      ? `This budget is too large to save (limit ${DATA_BODY_LIMIT.toUpperCase().replace("MB", " MB")})`
      : "Request is too large";
    return res.status(413).json({ error: message });
  }
  if (error?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Request body is not valid JSON" });
  }
  if (error?.expose && Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ error: "Request could not be read" });
  }
  console.error("Request failed:", error?.message || "Unknown error");
  res.status(500).json({ error: "Internal server error" });
});

// ── Start ───────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`BYB! server running at http://localhost:${PORT} (version ${APP_VERSION})`);
  console.log(`  Integrations API: ${API_KEY ? "enabled (/api/integrations/summary)" : "disabled — set BYB_API_KEY to enable"}`);
  console.log(`  Reconcile webhook: ${WEBHOOK_URL ? "enabled" : "disabled — set BYB_WEBHOOK_URL to enable"}`);
  if (fs.existsSync(DIST_DIR)) {
    console.log(`  App available at http://localhost:${PORT}`);
  } else {
    console.log(`  API only — run 'npm run dev' for the full app, or 'npm run build' first.`);
  }
});
