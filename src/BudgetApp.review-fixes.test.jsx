import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import BudgetApp from "./BudgetApp.jsx";

// ─────────────────────────────────────────────────────────────────────────────
// Fixes from REVIEW-2026-11-21 (Fable 5.2) that change what the household sees
// or what happens to its money. Input is dollar-shaped legacy data, as in the
// other BudgetApp suites; onSave hands back the same shape.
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
const lastSave = (onSave) => onSave.mock.calls[onSave.mock.calls.length - 1][0];
const balanceOf = (saved, id) => saved.categories.find((c) => c.id === id).envelopeBalance;

function renderApp(data) {
  const onSave = jest.fn();
  render(<BudgetApp initialData={{ users, transactions: [], recurring: [], assets: [], transfers: [], reconcileLog: [], ...data }} onSave={onSave} />);
  return onSave;
}

async function confirmDialog() {
  await act(async () => { fireEvent.click(screen.getByTestId("confirm-ok")); });
  await settle();
}

describe("Reconcile (John's rule, 2026-11-21) and undo (F-18)", () => {
  const household = () => ({
    unallocatedBalance: 100,
    categories: [
      salary,
      env("c-g", "Groceries", { baseAmount: 300, envelopeBalance: 50 }),
      env("c-f", "Fuel", { baseAmount: 100, envelopeBalance: -30 }),
      env("c-r", "Rates", { baseAmount: 200, envelopeBalance: -40 }),
      env("c-s", "Savings", { baseAmount: 50, envelopeBalance: 75, isAccumulating: true }),
    ],
  });

  test("surplus covers red first, then Unallocated covers the rest; undo puts every balance back", async () => {
    const onSave = renderApp(household());
    await settle();

    fireEvent.click(screen.getByTestId("reconcile-btn"));
    await settle();
    await confirmDialog();

    let saved = lastSave(onSave);
    // Groceries' 50 covers Rates (40, most overdrawn first) and 10 of Fuel;
    // Unallocated covers Fuel's last 20.
    expect(balanceOf(saved, "c-g")).toBe(0);
    expect(balanceOf(saved, "c-r")).toBe(0);
    expect(balanceOf(saved, "c-f")).toBe(0);
    expect(saved.unallocatedBalance).toBe(80);
    // Savings is never touched.
    expect(balanceOf(saved, "c-s")).toBe(75);
    const entry = saved.reconcileLog[0];
    expect(entry.fromUnallocated).toBe(20);
    expect(entry.unallocatedBefore).toBe(100);

    fireEvent.click(screen.getByTestId("nav-reports"));
    await settle();
    fireEvent.click(screen.getByTestId(`reconcile-undo-${entry.id}`));
    await settle();
    await confirmDialog();

    saved = lastSave(onSave);
    expect(balanceOf(saved, "c-g")).toBe(50);
    expect(balanceOf(saved, "c-f")).toBe(-30);
    expect(balanceOf(saved, "c-r")).toBe(-40);
    expect(balanceOf(saved, "c-s")).toBe(75);
    expect(saved.unallocatedBalance).toBe(100);
    expect(saved.reconcileLog[0].undoneAt).toEqual(expect.any(String));
    // Once undone, it cannot be undone again.
    expect(screen.queryByTestId(`reconcile-undo-${entry.id}`)).not.toBeInTheDocument();
  });

  test("undo is not offered once a balance has moved since", async () => {
    const onSave = renderApp(household());
    await settle();
    fireEvent.click(screen.getByTestId("reconcile-btn"));
    await settle();
    await confirmDialog();
    const entry = lastSave(onSave).reconcileLog[0];

    // A later reconcile-free change: set Unallocated by hand.
    fireEvent.click(screen.getByTestId("nav-reports"));
    await settle();
    expect(screen.getByTestId(`reconcile-undo-${entry.id}`)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Edit Unallocated/));
    const input = screen.getByDisplayValue("80.00");
    fireEvent.change(input, { target: { value: "90" } });
    fireEvent.click(screen.getByText("Set"));
    await settle();
    if (screen.queryByTestId("confirm-ok")) await confirmDialog();
    expect(screen.queryByTestId(`reconcile-undo-${entry.id}`)).not.toBeInTheDocument();
  });
});

describe("An envelope's history explains its balance (F-14)", () => {
  test("fills, income sent straight to it and transfers appear as muted rows", async () => {
    sessionStorage.setItem("byb_ui", JSON.stringify({ view: "transactions", txFilters: { categoryId: "c-g" } }));
    renderApp({
      unallocatedBalance: 0,
      categories: [salary, env("c-g", "Groceries", { baseAmount: 300, envelopeBalance: 330 }), env("c-f", "Fuel")],
      transactions: [{ id: "i1", date: "2026-06-02", amount: 100, type: "income", categoryId: "c-inc", description: "", allocations: [{ catId: "c-g", amount: 100 }], addedBy: "u-user1" }],
      transfers: [
        { id: "f1", date: "2026-06-03", fromId: "unallocated", toId: "c-g", amount: 200, kind: "fill", description: "", userId: "u-user1" },
        { id: "t1", date: "2026-06-04", fromId: "c-f", toId: "c-g", amount: 30, description: "petrol was cheap", userId: "u-user1" },
      ],
    });
    await settle();

    expect(screen.getByTestId("tx-envelope-name")).toHaveTextContent("Groceries");
    expect(screen.getByTestId("env-move-f1")).toHaveTextContent("Filled from Unallocated");
    expect(screen.getByTestId("env-move-f1")).toHaveTextContent("+$200.00");
    expect(screen.getByTestId("env-move-alloc-i1")).toHaveTextContent("From Salary");
    expect(screen.getByTestId("env-move-alloc-i1")).toHaveTextContent("+$100.00");
    expect(screen.getByTestId("env-move-t1")).toHaveTextContent("Transfer from Fuel · petrol was cheap");
  });

  test("an income source's header shows no balance", async () => {
    sessionStorage.setItem("byb_ui", JSON.stringify({ view: "transactions", txFilters: { categoryId: "c-inc" } }));
    renderApp({ unallocatedBalance: 0, categories: [salary, env("c-g", "Groceries")] });
    await settle();
    expect(screen.getByTestId("tx-envelope-name")).toHaveTextContent("Salary");
    expect(screen.queryByTestId("tx-envelope-balance")).not.toBeInTheDocument();
  });
});

describe("The expense form says what the envelope will have left (F-16)", () => {
  test("left, and over", async () => {
    sessionStorage.setItem("byb_ui", JSON.stringify({ view: "transactions" }));
    renderApp({ unallocatedBalance: 0, categories: [salary, env("c-g", "Groceries", { baseAmount: 300, envelopeBalance: 50 })] });
    await settle();
    fireEvent.click(screen.getByTestId("add-tx"));
    fireEvent.change(screen.getByTestId("tx-category"), { target: { value: "c-g" } });
    fireEvent.change(screen.getByTestId("tx-amount"), { target: { value: "15.50" } });
    expect(screen.getByTestId("tx-after")).toHaveTextContent("Groceries will have $34.50 left");
    fireEvent.change(screen.getByTestId("tx-amount"), { target: { value: "60" } });
    expect(screen.getByTestId("tx-after")).toHaveTextContent("Groceries will be $10.00 over");
  });

  test("a blank date stops the save and says why (F-22)", async () => {
    sessionStorage.setItem("byb_ui", JSON.stringify({ view: "transactions" }));
    const onSave = renderApp({ unallocatedBalance: 0, categories: [salary, env("c-g", "Groceries", { envelopeBalance: 50 })] });
    await settle();
    const before = onSave.mock.calls.length;
    fireEvent.click(screen.getByTestId("add-tx"));
    fireEvent.change(screen.getByTestId("tx-date"), { target: { value: "" } });
    fireEvent.change(screen.getByTestId("tx-amount"), { target: { value: "5" } });
    fireEvent.submit(screen.getByTestId("tx-form"));
    await settle();
    expect(screen.getByText("Choose a date")).toBeInTheDocument();
    expect(onSave.mock.calls.length).toBe(before);
  });
});

describe("A short integrations key is a suggestion, not a stop (DEC-028)", () => {
  const replyWith = (notices) => {
    global.fetch.mockImplementation((url) => Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(String(url).includes("/api/admin/notices") ? notices : { ok: true }),
    }));
  };
  afterEach(() => {
    global.fetch.mockImplementation(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) }));
  });

  test("the owner sees a gentle reminder in Settings when the key is short", async () => {
    replyWith({ apiKeyShort: true, recommendedApiKeyLength: 24 });
    renderApp({ unallocatedBalance: 0, categories: [salary] });
    await settle();
    fireEvent.click(screen.getByTestId("settings-btn"));
    await settle();
    await settle();
    const notice = screen.getByTestId("api-key-notice");
    expect(notice).toHaveTextContent("shorter than the recommended 24 characters");
    expect(notice).toHaveTextContent("It still works");
  });

  test("no reminder when the key is fine", async () => {
    replyWith({ apiKeyShort: false, recommendedApiKeyLength: 24 });
    renderApp({ unallocatedBalance: 0, categories: [salary] });
    await settle();
    fireEvent.click(screen.getByTestId("settings-btn"));
    await settle();
    await settle();
    expect(screen.queryByTestId("api-key-notice")).not.toBeInTheDocument();
  });
});
