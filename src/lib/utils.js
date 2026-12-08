import { MONEY_SCALE, centsToInput, parseAUDToCents as parseHundredths, parseImportedAUDToCents } from "../../money-schema.js";

export const uid = () =>
  (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : "id-" + Math.random().toString(36).slice(2, 10));

// ── Household settings: currency, locale, time zone (F-06, F-07) ───────────
//
// One household, one set: the budget belongs to the household, not to whichever
// device is asking, so these live in the budget file and every device formats
// the same way. A file with no settings is an Australian household in
// Melbourne, which is every household that existed before this was added, so
// nothing changes for them.
//
// Storage is the same for every currency: integer hundredths of the unit. Yen
// has no minor unit, so a yen household simply never has a non-zero remainder;
// the input parser refuses decimals for it rather than storing fractions.
export const CURRENCIES = [
  { code: "USD", name: "US dollar", locale: "en-US" },
  { code: "EUR", name: "Euro", locale: "en-IE" },
  { code: "JPY", name: "Japanese yen", locale: "ja-JP" },
  { code: "GBP", name: "British pound", locale: "en-GB" },
  { code: "CNY", name: "Chinese yuan", locale: "zh-CN" },
  { code: "AUD", name: "Australian dollar", locale: "en-AU" },
  { code: "CAD", name: "Canadian dollar", locale: "en-CA" },
];

export const DEFAULT_SETTINGS = Object.freeze({ currency: "AUD", locale: "en-AU", timeZone: "Australia/Melbourne" });

let current = { ...DEFAULT_SETTINGS };
let moneyFormat = null;
let dateFormat = null;

export function setHouseholdSettings(settings) {
  const next = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  if (next.currency === current.currency && next.locale === current.locale && next.timeZone === current.timeZone && moneyFormat) return;
  current = next;
  moneyFormat = null;
  dateFormat = null;
}

export const householdSettings = () => current;

const fractionDigits = () => (current.currency === "JPY" ? 0 : 2);

export const fmtMoney = (cents) => {
  if (!moneyFormat) {
    moneyFormat = new Intl.NumberFormat(current.locale, {
      style: "currency", currency: current.currency, currencyDisplay: "narrowSymbol",
      minimumFractionDigits: fractionDigits(), maximumFractionDigits: fractionDigits(),
    });
  }
  return moneyFormat.format((cents || 0) / MONEY_SCALE);
};

// The name every call site already uses. Kept so 100+ call sites and the
// protected regression suite need no edits; it formats in the household's
// currency, which is AUD unless the household chose otherwise.
export const fmtAUD = fmtMoney;

// Just the symbol, for labels like "Amount ($)".
export const currencySymbol = () =>
  (new Intl.NumberFormat(current.locale, { style: "currency", currency: current.currency, currencyDisplay: "narrowSymbol" })
    .formatToParts(0).find((p) => p.type === "currency") || { value: "$" }).value;

// What people type in an amount box: "$1,500", "1,500.00", ".50", "5." or
// "-$50". Each becomes the plain "1500.00" the reader takes. Anything else is
// passed on unchanged, so it is still refused rather than read as $0.
const TYPED_AMOUNT = /^(-?)\$?(\d{1,3}(?:,\d{3})+|\d*)(?:\.(\d{0,2}))?$/;
export function plainAmount(value) {
  const text = String(value ?? "").trim();
  const match = TYPED_AMOUNT.exec(text);
  if (!match) return text;
  const [, sign, whole, fraction = ""] = match;
  if (!whole && !fraction) return text;
  return `${sign}${whole.replace(/,/g, "") || "0"}${fraction ? `.${fraction}` : ""}`;
}

export function parseAUDToCents(value, options) {
  const plain = plainAmount(value);
  if (fractionDigits() === 0 && /\.\d/.test(plain)) {
    throw new TypeError(`${current.currency} has no cents. Enter a whole amount.`);
  }
  return parseHundredths(plain, options);
}

export { centsToInput, parseImportedAUDToCents };

export const monthKey = (iso) => (iso || "").slice(0, 7);

// Every date this app stores is a calendar date in the household's time zone
// (Melbourne unless the household chose otherwise), so "today" has to be that
// zone's today. Deriving it from UTC put the app a day behind between local
// midnight and 10am (11am in daylight saving), which filed a morning shop into
// the previous month.
//
// The zone is fixed rather than read from the browser or the TZ env var. The
// budget period belongs to the household, not to whichever device is asking: if
// one phone were away on holiday, or a laptop's clock were set to the wrong
// zone, the same shop would land in a different month for each person. The
// server has no usable zone to read either — its container ships without TZ set,
// so Node resolves to UTC, which is the bug being fixed here.
export const MELBOURNE_TZ = "Australia/Melbourne";

// en-CA renders dates as YYYY-MM-DD, the shape stored everywhere in this app.
// Intl carries the daylight-saving rules, so AEST/AEDT is handled rather than
// approximated with a fixed offset.
const householdDateFormat = () => {
  if (!dateFormat) {
    dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: current.timeZone || MELBOURNE_TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  }
  return dateFormat;
};

export const todayISO = () => householdDateFormat().format(new Date());

// The household's calendar date for a moment in time, such as a saved
// createdAt. Slicing the stored UTC time gives the wrong day for part of
// every day in Australia.
export const dateInHousehold = (instant) => {
  const when = new Date(instant);
  if (Number.isNaN(when.getTime())) return "";
  return householdDateFormat().format(when);
};

// "28 Nov", with the year only when it is not this year (F-35). Stored
// dates stay YYYY-MM-DD; this is display only.
export function formatShortDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return iso || "";
  const [y, m, d] = iso.split("-").map(Number);
  const sameYear = String(y) === todayISO().slice(0, 4);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(current.locale, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" });
}

export const dayOfMonth = (iso) => Number((iso || "").slice(8, 10)) || 0;

const lastDayOfMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

const pad = (n) => String(n).padStart(2, "0");

// `anchorDay` is the day of the month a recurring rule is meant to fall on.
// Monthly cycles have to clamp into short months — 31 January becomes 28
// February — and if the clamped date then becomes the anchor for the next cycle
// the rule is pulled back to the 28th permanently. Callers holding the intended
// day pass it so the rule can return to it; everyone else gets the day of `iso`,
// which is the same value right up until a clamp happens.
export function addPeriod(iso, frequency, anchorDay) {
  if (frequency === "monthly") {
    const [y, m] = iso.split("-").map(Number);
    const year = m === 12 ? y + 1 : y;
    const month = m === 12 ? 1 : m + 1;
    const day = Math.min(anchorDay || dayOfMonth(iso), lastDayOfMonth(year, month));
    return `${year}-${pad(month)}-${pad(day)}`;
  }
  // Weekly and fortnightly are plain day counts on a date-only value, so UTC
  // arithmetic is exactly right here and daylight saving cannot reach them.
  const d = new Date(iso + "T00:00:00Z");
  if (frequency === "weekly") d.setUTCDate(d.getUTCDate() + 7);
  else if (frequency === "fortnightly") d.setUTCDate(d.getUTCDate() + 14);
  return d.toISOString().slice(0, 10);
}

export function formatMonth(m) {
  const [y, mm] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function formatMonthShort(m) {
  const [y, mm] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString("en-AU", { month: "short", year: "2-digit", timeZone: "UTC" });
}

// Generate months between two YYYY-MM strings inclusive
export function genMonthRange(startMo, endMo) {
  const months = [];
  let [y, m] = startMo.split("-").map(Number);
  const [ey, em] = endMo.split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return months;
}
