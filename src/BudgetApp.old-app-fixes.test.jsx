import React from "react";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import BudgetApp from "./BudgetApp.jsx";

// ─────────────────────────────────────────────────────────────────────────────
// The old app kept, with fixes (PLAN-2026-12-08-keep-old-app.md): light by
// default, the review's bug fixes that apply to this code, short envelope rows.
// Input is dollar-shaped legacy data, as in the other BudgetApp suites.
// ─────────────────────────────────────────────────────────────────────────────

beforeAll(() => {
  global.fetch = jest.fn(() =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) })
  );
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("byb_token", "test-token");
  localStorage.setItem("byb_user", "u-user1");
  localStorage.setItem("byb_welcomed", "1");
  localStorage.setItem("byb_named_u-user1", "1");
  global.fetch.mockClear();
});

const users = [{ id: "u-user1", name: "Tester", role: "owner", colour: "#7FB069", hasSeenWelcome: true }];
const env = (id, name, extra = {}) => ({ id, name, type: "expense", colour: "#7FB069", baseAmount: 0, envelopeBalance: 0, isAccumulating: false, ...extra });
const salary = { id: "c-inc", name: "Salary", type: "income", colour: "#7FB069", monthlyBudget: null };

async function settle() { await act(async () => { await Promise.resolve(); }); }

function renderApp(data = {}) {
  const onSave = jest.fn();
  render(<BudgetApp initialData={{ users, categories: [salary, env("c-a", "Alpha")], transactions: [], recurring: [], assets: [], transfers: [], reconcileLog: [], ...data }} onSave={onSave} />);
  return onSave;
}

describe("Light by default", () => {
  const phoneIsDark = () => {
    window.matchMedia = jest.fn((query) => ({ matches: query.includes("dark"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  };

  test("opens light even when the phone is dark, until Dark is chosen", async () => {
    phoneIsDark();
    renderApp();
    await settle();
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  test("a chosen Dark is kept", async () => {
    phoneIsDark();
    localStorage.setItem("byb_theme", "dark");
    renderApp();
    await settle();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});

describe("Bill form", () => {
  test("Edit on a second bill shows and saves that bill, not the first", async () => {
    const bill = (id, label, amount) => ({ id, label, amount, type: "expense", categoryId: "c-a", frequency: "monthly", nextDueDate: "2099-01-15", dueDay: 15, addedBy: "u-user1" });
    const onSave = renderApp({ recurring: [bill("r-rent", "Rent", 400), bill("r-net", "Internet", 80)] });
    await settle();
    fireEvent.click(screen.getByTestId("nav-recurring"));
    const rowOf = (label) => screen.getAllByRole("row").find((row) => within(row).queryByText(label));
    fireEvent.click(within(rowOf("Rent")).getByRole("button", { name: "Edit" }));
    fireEvent.click(within(rowOf("Internet")).getByRole("button", { name: "Edit" }));
    const label = screen.getByDisplayValue("Internet");
    expect(screen.getByDisplayValue("80.00")).toBeInTheDocument();
    fireEvent.change(label, { target: { value: "Internet and phone" } });
    fireEvent.submit(label.closest("form"));
    const saved = onSave.mock.calls.at(-1)[0].recurring;
    expect(saved.find((r) => r.id === "r-net")).toMatchObject({ label: "Internet and phone", amount: 80 });
    expect(saved.find((r) => r.id === "r-rent")).toMatchObject({ label: "Rent", amount: 400 });
  });
});

describe("Home's Fill this envelope", () => {
  test("says what the fill will add, for a saving envelope too", async () => {
    jest.useFakeTimers({ now: new Date("2026-06-15T09:00:00Z") });
    try {
      renderApp({ categories: [salary, env("c-s", "Holiday", { isAccumulating: true, baseAmount: 200, envelopeBalance: 1000 })] });
      await act(async () => { await Promise.resolve(); });
      fireEvent.touchStart(screen.getByText("Holiday"), { touches: [{ clientX: 200, clientY: 400 }] });
      act(() => { jest.advanceTimersByTime(600); });
      expect(screen.getByText("Adds $200.00 from Unallocated")).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("An amount of 0", () => {
  test("the transaction form says so instead of doing nothing", async () => {
    const onSave = renderApp();
    await settle();
    fireEvent.click(screen.getByTestId("nav-transactions"));
    fireEvent.click(screen.getByTestId("add-tx"));
    const amount = screen.getByTestId("tx-amount");
    fireEvent.change(amount, { target: { value: "0" } });
    expect(screen.queryByText("Enter an amount more than zero")).not.toBeInTheDocument();
    const calls = onSave.mock.calls.length;
    fireEvent.click(screen.getByTestId("tx-save"));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an amount more than zero");
    expect(amount).toHaveAttribute("aria-invalid", "true");
    expect(onSave.mock.calls.length).toBe(calls);
    fireEvent.change(amount, { target: { value: "12.50" } });
    expect(screen.queryByText("Enter an amount more than zero")).not.toBeInTheDocument();
  });

  test("the bill form says so instead of doing nothing", async () => {
    const onSave = renderApp();
    await settle();
    fireEvent.click(screen.getByTestId("nav-recurring"));
    fireEvent.click(screen.getByRole("button", { name: "Add bill" }));
    const form = document.querySelector("form");
    const [label] = within(form).getAllByRole("textbox");
    fireEvent.change(label, { target: { value: "Rent" } });
    const amount = within(form).getByRole("spinbutton");
    fireEvent.change(amount, { target: { value: "0" } });
    const calls = onSave.mock.calls.length;
    fireEvent.submit(form);
    expect(within(form).getByRole("alert")).toHaveTextContent("Enter an amount more than zero");
    expect(amount).toHaveAttribute("aria-invalid", "true");
    expect(onSave.mock.calls.length).toBe(calls);
  });
});

describe("The footer's last updated date", () => {
  const footer = () => screen.getByText(/^Active:/);

  test("counts transfers, reconciles and adjustments, in the household's time zone", async () => {
    const tx = { id: "t-1", date: "2026-06-10", amount: 5, type: "expense", categoryId: "c-a", description: "Bread", allocations: [], addedBy: "u-user1", createdAt: "2026-06-10T03:00:00.000Z" };
    // 22:30 UTC on 15 June is 8:30 am on 16 June in Melbourne.
    const transfer = { id: "x-1", date: "2026-06-16", fromId: "c-a", toId: "c-b", amount: 0, description: "", createdAt: "2026-06-15T22:30:00.000Z" };
    renderApp({ categories: [salary, env("c-a", "Alpha"), env("c-b", "Beta")], transactions: [tx], transfers: [transfer] });
    await settle();
    expect(footer()).toHaveTextContent("last updated 2026-06-16");
  });

  test("a reconcile or an adjustment counts too", async () => {
    renderApp({
      reconcileLog: [{ id: "r-1", date: "2026-06-20", at: "2026-06-20T01:00:00.000Z", userId: "u-user1", pooled: 0, toppedUp: 0, returned: 0 }],
      adjustments: [{ id: "a-1", date: "2026-06-21", at: "2026-06-21T01:00:00.000Z", userId: "u-user1", kind: "unallocated", amount: 0 }],
    });
    await settle();
    expect(footer()).toHaveTextContent("last updated 2026-06-21");
  });
});

describe("Save a backup (iPhone app)", () => {
  const { AppContext } = require("./app/appContext.js");
  const { AppSettingsSection } = require("./app/AppSettingsSection.jsx");
  const styles = { buttonGhost: {}, textMuted: "#666", text: "#000" };
  const renderSection = (saveBackup) => render(
    <AppContext.Provider value={{ connection: { mode: "phone" }, saveBackup, restoreBackup: jest.fn(), startMoveToServer: jest.fn(), changeConnection: jest.fn(), openTailscaleGuide: jest.fn(), lock: { available: false } }}>
      <AppSettingsSection styles={styles} sectionTitle={{}} />
    </AppContext.Provider>
  );
  const button = () => screen.getByTestId("app-backup");

  test("says when it is done, and a second press while it works does nothing", async () => {
    let finish;
    const saveBackup = jest.fn(() => new Promise((resolve) => { finish = resolve; }));
    renderSection(saveBackup);
    // The message box is on the page before the message, so VoiceOver reads it.
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("");
    await act(async () => { fireEvent.click(button()); });
    expect(button()).toHaveTextContent("Making the backup…");
    expect(button()).toHaveAttribute("aria-busy", "true");
    await act(async () => { fireEvent.click(button()); });
    expect(saveBackup).toHaveBeenCalledTimes(1);
    await act(async () => { finish("shared"); });
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("Backup saved.");
    expect(button()).not.toHaveTextContent("Making the backup…");
    expect(button()).not.toHaveAttribute("aria-busy");
  });

  test("closing the share sheet is not an error", async () => {
    renderSection(jest.fn(() => Promise.resolve("cancelled")));
    await act(async () => { fireEvent.click(button()); });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  test("a backup that fails says so", async () => {
    renderSection(jest.fn(() => Promise.reject(new Error("disk full"))));
    await act(async () => { fireEvent.click(button()); });
    expect(screen.getByRole("alert")).toHaveTextContent("The backup couldn't be saved. Try again.");
  });
});

describe("Reset password", () => {
  test("says it is working, and a second press does not reset it again", async () => {
    renderApp({ users: [...users, { id: "u-robin", name: "Robin", role: "member", colour: "#7FB069", hasSeenWelcome: true }] });
    await settle();
    fireEvent.click(screen.getByTestId("settings-btn"));
    await settle();
    let answer;
    global.fetch = jest.fn((url) => (String(url).includes("reset-password")
      ? new Promise((resolve) => { answer = resolve; })
      : Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) })));
    const resetButton = () => screen.getByRole("button", { name: /^Reset password|^Resetting/ });
    fireEvent.click(resetButton());
    await settle();
    await act(async () => { fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Reset password" })); });
    await settle();
    expect(resetButton()).toHaveAttribute("aria-busy", "true");
    expect(resetButton()).toHaveTextContent("Resetting…");
    fireEvent.click(resetButton());
    await settle();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await act(async () => { answer({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, temporaryPassword: "temp-pass-1234" }) }); });
    await settle();
    expect(screen.getByText(/Robin's password was reset/)).toBeInTheDocument();
    expect(resetButton()).not.toHaveAttribute("aria-busy");
    expect(resetButton()).toHaveTextContent("Reset password");
    expect(global.fetch.mock.calls.filter(([url]) => String(url).includes("reset-password"))).toHaveLength(1);
  });
});

describe("The amount reader", () => {
  const { parseAUDToCents } = require("./lib/utils.js");
  // A number box passes ".50" and "5." on as typed; the Fill panel read them as $0.
  test("reads what an amount box passes on as the person meant it", () => {
    expect(parseAUDToCents(".50")).toBe(50);
    expect(parseAUDToCents("5.")).toBe(500);
    expect(parseAUDToCents("1,500")).toBe(150000);
    expect(parseAUDToCents("$1,500.00")).toBe(150000);
    expect(parseAUDToCents("-$50", { allowNegative: true })).toBe(-5000);
  });

  test.each(["1,50", "1500,000", "$", "abc", "", "12.345", "1.2.3", "--5", "$-5"])("still refuses %p", (value) => {
    expect(() => parseAUDToCents(value, { allowNegative: true })).toThrow();
  });
});

describe("The income sheet", () => {
  test("closing it forgets the envelope it was opened for", async () => {
    jest.useFakeTimers({ now: new Date("2026-06-15T09:00:00Z") });
    global.setMobileViewport();
    renderApp({ categories: [salary, env("c-a", "Alpha"), env("c-b", "Bravo")] });
    await act(async () => { await Promise.resolve(); });
    fireEvent.touchStart(screen.getByText("Bravo"), { touches: [{ clientX: 200, clientY: 400 }] });
    act(() => { jest.advanceTimersByTime(600); });
    jest.useRealTimers();
    fireEvent.click(screen.getByText("Add income here"));
    const sheet = () => screen.getByTestId("income-sheet");
    expect(within(sheet()).getByDisplayValue(/^Bravo/)).toBeInTheDocument();
    fireEvent.click(within(sheet()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByTestId("income-sheet")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("add-income-btn"));
    expect(within(sheet()).queryByDisplayValue(/^Bravo/)).not.toBeInTheDocument();
  });
});

describe("Description suggestions", () => {
  test("Escape closes the suggestions first, and only then the form", async () => {
    const bread = { id: "t-1", date: "2026-06-10", amount: 5, type: "expense", categoryId: "c-a", description: "Bread", allocations: [], addedBy: "u-user1", createdAt: "2026-06-10T03:00:00.000Z" };
    renderApp({ transactions: [bread] });
    await settle();
    fireEvent.click(screen.getByTestId("nav-transactions"));
    fireEvent.click(screen.getByTestId("add-tx"));
    const description = screen.getByTestId("tx-description");
    fireEvent.focus(description);
    fireEvent.change(description, { target: { value: "Br" } });
    expect(screen.getByRole("listbox", { name: "Previous descriptions" })).toBeInTheDocument();
    fireEvent.keyDown(description, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByTestId("tx-form")).toBeInTheDocument();
    fireEvent.keyDown(description, { key: "Escape" });
    expect(screen.queryByTestId("tx-form")).not.toBeInTheDocument();
  });
});

describe("The paste box", () => {
  test("a row it can't read is skipped and counted, not a reason to drop the whole paste", async () => {
    const onSave = renderApp();
    await settle();
    fireEvent.click(screen.getByTestId("nav-reports"));
    fireEvent.click(screen.getByRole("button", { name: "Import Transactions" }));
    const pasted = [
      { date: "2026-06-10", amount: "lots", type: "expense", description: "Unreadable" },
      null,
      { date: "2026-06-11", amount: 12.5, type: "expense", description: "Milk" },
    ];
    fireEvent.change(document.querySelector("textarea"), { target: { value: JSON.stringify(pasted) } });
    fireEvent.click(screen.getByRole("button", { name: "Import Transactions" }));
    await settle();
    expect(screen.getByTestId("toast")).toHaveTextContent(/Imported 1 transaction · 2 skipped/);
    const saved = onSave.mock.calls.at(-1)[0].transactions;
    expect(saved.map((t) => t.description)).toEqual(["Milk"]);
  });
});

describe("Add income", () => {
  test("an empty extra envelope row doesn't stop Add income", async () => {
    const onSave = renderApp({ categories: [salary, env("c-a", "Alpha"), env("c-b", "Bravo")] });
    await settle();
    fireEvent.click(screen.getByTestId("add-income-btn"));
    fireEvent.change(screen.getByTestId("income-amount"), { target: { value: "100" } });
    fireEvent.click(screen.getByTestId("alloc-split"));
    const splitAmounts = () => screen.getAllByRole("spinbutton").filter((box) => box !== screen.getByTestId("income-amount"));
    fireEvent.change(splitAmounts()[0], { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: /Add another envelope/ }));
    expect(splitAmounts()).toHaveLength(2);
    expect(screen.getByTestId("income-submit")).toBeEnabled();
    const saves = onSave.mock.calls.length;
    fireEvent.click(screen.getByTestId("income-submit"));
    await settle();
    expect(onSave.mock.calls.length).toBeGreaterThan(saves);
  });
});

describe("Short envelope rows on Envelopes", () => {
  test("Edit and Fill sit on the status line, under the bar, with the amounts on the name's line", async () => {
    renderApp({ categories: [salary, env("c-a", "Alpha", { baseAmount: 400, envelopeBalance: 200 })], unallocatedBalance: 500 });
    await settle();
    fireEvent.click(screen.getByTestId("nav-categories"));
    const card = document.querySelector("[data-env-id='c-a']");
    const statusLine = screen.getByTestId("env-status-c-a").parentElement;
    expect(statusLine).toHaveTextContent("On track");
    expect(statusLine).toHaveTextContent("50% of $400.00 a month");
    expect(within(statusLine).getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(within(statusLine).getByRole("button", { name: "Fill" })).toBeInTheDocument();
    const nameLine = within(card).getByText("Alpha").parentElement;
    expect(nameLine).toHaveTextContent("$200.00");
    expect(nameLine).toHaveTextContent("/ $400.00");
    expect(nameLine.nextElementSibling).toBe(screen.getByTestId("env-meter-c-a"));
  });
});

describe("Messages are read aloud", () => {
  // A live region that appears already holding its text is often not read by
  // VoiceOver, so the region is always there and the text is put into it.
  test("the message strip's text goes into a region that was already on the page", async () => {
    renderApp({ recurring: [{ id: "r-1", label: "Rent", amount: 400, type: "expense", categoryId: "c-a", frequency: "monthly", nextDueDate: "2099-01-15", dueDay: 15, addedBy: "u-user1" }] });
    await settle();
    const region = document.querySelector("[data-testid='announcer']");
    expect(region).toHaveAttribute("role", "status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toHaveTextContent("");
    fireEvent.click(screen.getByTestId("nav-transactions"));
    fireEvent.click(screen.getByTestId("add-tx"));
    fireEvent.change(screen.getByTestId("tx-amount"), { target: { value: "12.50" } });
    fireEvent.click(screen.getByTestId("tx-save"));
    await settle();
    expect(screen.getByTestId("toast")).toHaveTextContent(/.+/);
    expect(document.querySelector("[data-testid='announcer']")).toBe(region);
    expect(region).toHaveTextContent(screen.getByTestId("toast").textContent);
    expect(screen.getByTestId("toast")).not.toHaveAttribute("role");
  });
});

// On an iPhone the page is drawn under the clock and the camera cut-out
// (viewport-fit=cover). The top bar must sit below that area, or the status bar
// covers it and takes its touches (John on Trinidad, 9 Dec).
describe("The top bar on an iPhone", () => {
  const fs = require("fs");
  const path = require("path");
  const { buildStyles } = require("./styles/buildStyles.js");
  const css = fs.readFileSync(path.join(__dirname, "styles", "global.css"), "utf8");

  test("the bar's height includes the status bar area", () => {
    expect(css).toMatch(/--byb-header-h:\s*calc\(var\(--byb-header-bar-h\) \+ env\(safe-area-inset-top, 0px\)\);/);
    const phone = css.slice(css.indexOf("@media (max-width: 767px)"));
    expect(phone).toMatch(/--byb-header-bar-h:\s*53px;/);
  });

  test("the bar's buttons sit below the status bar area", () => {
    for (const mobile of [true, false]) {
      const { header } = buildStyles("light", mobile);
      expect(header.height).toBe("var(--byb-header-h)");
      expect(header.boxSizing).toBe("border-box");
      expect(header.padding).toMatch(/^env\(safe-area-inset-top, 0px\) /);
    }
  });
});
