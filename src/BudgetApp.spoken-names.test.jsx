import React from "react";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import { computeAccessibleName } from "dom-accessibility-api";
import BudgetApp from "./BudgetApp.jsx";

// Every button and field on each screen, and in the forms that open from them,
// has a name VoiceOver can read (8 Dec 2026: names added without changing what
// anyone sees). Run at desktop and phone widths.

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("byb_token", "t"); localStorage.setItem("byb_user", "u1");
  localStorage.setItem("byb_welcomed", "1"); localStorage.setItem("byb_named_u1", "1");
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) }));
});
const users = [{ id: "u1", name: "Tester", role: "owner", colour: "#7FB069", hasSeenWelcome: true }, { id: "u2", name: "Robin", role: "member", colour: "#7FB069" }];
const env = (id, name, x = {}) => ({ id, name, type: "expense", colour: "#7FB069", baseAmount: 400, envelopeBalance: 200, isAccumulating: false, ...x });
const data = { users, categories: [{ id: "inc", name: "Salary", type: "income", colour: "#7FB069" }, env("a", "Alpha"), env("b", "Bravo", { targetAmount: 1000, targetDate: "2027-01-01", isAccumulating: true })],
  transactions: [{ id: "t1", date: "2026-06-10", amount: 5, type: "expense", categoryId: "a", description: "Bread", allocations: [], addedBy: "u1", createdAt: "2026-06-10T01:00:00Z" }],
  recurring: [{ id: "r1", label: "Rent", amount: 100, type: "expense", categoryId: "a", frequency: "monthly", nextDueDate: "2099-01-01", dueDay: 1, addedBy: "u1" }],
  assets: [{ id: "as1", name: "Car", value: 1000, type: "asset" }], transfers: [], reconcileLog: [], unallocatedBalance: 300 };
const unnamed = (where) => Array.from(document.querySelectorAll("button, [role=button], a[href], input, select, textarea"))
  .filter((el) => !el.closest("[aria-hidden=true]") && el.type !== "hidden" && !el.hidden)
  .filter((el) => !computeAccessibleName(el).trim())
  .map((el) => `${where}: <${el.tagName.toLowerCase()} ${el.getAttribute("type") || ""} testid=${el.getAttribute("data-testid") || ""} class=${el.className || ""}> ${el.outerHTML.slice(0, 160)}`);

for (const mobile of [false, true]) {
  test(`every button and field has a spoken name, ${mobile ? "phone" : "desktop"}`, async () => {
    if (mobile) global.setMobileViewport();
    render(<BudgetApp initialData={data} onSave={jest.fn()} />);
    await act(async () => { await Promise.resolve(); });
    const out = [];
    for (const v of ["dashboard", "transactions", "categories", "recurring", "reports"]) {
      const nav = screen.queryAllByTestId(`nav-${v}`)[0];
      if (nav) fireEvent.click(nav);
      await act(async () => { await Promise.resolve(); });
      out.push(...unnamed(v));
      if (v === "transactions") { const add = screen.queryByTestId("add-tx"); if (add) { fireEvent.click(add); out.push(...unnamed("tx-form")); } }
    }
    fireEvent.click(screen.getAllByTestId("nav-dashboard")[0]);
    fireEvent.click(screen.getByTestId("add-income-btn"));
    fireEvent.click(screen.getByTestId("alloc-split"));
    out.push(...unnamed("income"));
    fireEvent.click(screen.getAllByTestId("nav-categories")[0]);
    await act(async () => { await Promise.resolve(); });
    const fillAll = screen.queryAllByRole("button").find((b) => /fill with income|fill envelopes/i.test(b.textContent));
    if (fillAll) { fireEvent.click(fillAll); out.push(...unnamed("fill-panel")); }
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    out.push(...unnamed("cat-form"));
    fireEvent.click(screen.getAllByTestId("nav-recurring")[0]);
    await act(async () => { await Promise.resolve(); });
    const addBill = screen.queryAllByRole("button").find((b) => /add bill/i.test(b.textContent));
    fireEvent.click(addBill);
    out.push(...unnamed("bill-form"));
    fireEvent.click(screen.getByTestId("settings-btn"));
    await act(async () => { await Promise.resolve(); });
    out.push(...unnamed("settings"));
    expect([...new Set(out)]).toEqual([]);
  });
}
