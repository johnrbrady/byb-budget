import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import BudgetApp from "./BudgetApp.jsx";
import { TOUR_STEPS, tourDoneKey } from "./components/Tour.jsx";

beforeAll(() => {
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) }));
  Element.prototype.scrollIntoView = jest.fn();
});

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  localStorage.setItem("byb_token", "test-token");
  localStorage.setItem("byb_user", "u-user1");
  localStorage.setItem("byb_named_u-user1", "1");
});

afterEach(() => { jest.useRealTimers(); });

const newUser = [{ id: "u-user1", name: "Tester", role: "owner", colour: "#7FB069" }];
const seenUser = [{ ...newUser[0], hasSeenWelcome: true }];

function renderApp(users) {
  return render(<BudgetApp initialData={{ users, transactions: [], categories: [], recurring: [], assets: [], transfers: [], reconcileLog: [], unallocatedBalance: 0 }} onSave={jest.fn()} />);
}

async function settle() {
  await act(async () => { await Promise.resolve(); jest.advanceTimersByTime(500); });
}

test("the tour opens after the welcome on first open, and Skip tour ends it for good", async () => {
  renderApp(newUser);
  await settle();
  expect(screen.queryByTestId("tour")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText(/Agree and let's get started/));
  await settle();
  expect(screen.getByTestId("tour-card")).toHaveTextContent("Take a quick tour?");
  fireEvent.click(screen.getByTestId("tour-skip"));
  expect(screen.queryByTestId("tour")).not.toBeInTheDocument();
  expect(localStorage.getItem(tourDoneKey("u-user1"))).toBe("1");
});

test("people who have seen the welcome before aren't shown the tour unasked", async () => {
  localStorage.setItem("byb_welcomed", "1");
  renderApp(seenUser);
  await settle();
  expect(screen.queryByTestId("tour")).not.toBeInTheDocument();
});

test("unticked parts are left out, steps move through the screens, and the tour can be skipped from any step", async () => {
  localStorage.setItem("byb_welcomed", "1");
  renderApp(seenUser);
  await settle();
  fireEvent.click(screen.getByTestId("settings-btn"));
  fireEvent.click(await screen.findByTestId("settings-tour"));
  await settle();

  // Leave out everything but income, envelopes and bills.
  for (const s of TOUR_STEPS) {
    if (!["income", "fill", "bills"].includes(s.id)) fireEvent.click(screen.getByTestId(`tour-pick-${s.id}`));
  }
  fireEvent.click(screen.getByTestId("tour-start"));
  await settle();
  expect(screen.getByTestId("tour-progress")).toHaveTextContent("Step 1 of 3");
  expect(screen.getByTestId("tour-card")).toHaveTextContent("Add income when money lands");
  expect(screen.getByTestId("nav-dashboard")).toHaveAttribute("aria-current", "page");

  fireEvent.click(screen.getByTestId("tour-next"));
  await settle();
  expect(screen.getByTestId("tour-card")).toHaveTextContent("Fill your envelopes each month");
  expect(screen.getByTestId("nav-categories")).toHaveAttribute("aria-current", "page");

  fireEvent.click(screen.getByTestId("tour-back"));
  await settle();
  expect(screen.getByTestId("tour-progress")).toHaveTextContent("Step 1 of 3");

  fireEvent.click(screen.getByTestId("tour-next"));
  await settle();
  fireEvent.click(screen.getByTestId("tour-next"));
  await settle();
  expect(screen.getByTestId("tour-card")).toHaveTextContent("Set up your regular bills");
  expect(screen.getByTestId("nav-recurring")).toHaveAttribute("aria-current", "page");

  // Skip from the middle of the tour: it closes and goes back to Home.
  fireEvent.click(screen.getByTestId("tour-skip"));
  await settle();
  expect(screen.queryByTestId("tour")).not.toBeInTheDocument();
  expect(screen.getByTestId("nav-dashboard")).toHaveAttribute("aria-current", "page");
});

test("every step finishes with Finish, and Escape skips the tour", async () => {
  localStorage.setItem("byb_welcomed", "1");
  renderApp(seenUser);
  await settle();
  fireEvent.click(screen.getByTestId("settings-btn"));
  fireEvent.click(await screen.findByTestId("settings-tour"));
  await settle();
  fireEvent.click(screen.getByTestId("tour-start"));
  await settle();
  for (let i = 1; i < TOUR_STEPS.length; i++) {
    expect(screen.getByTestId("tour-progress")).toHaveTextContent(`Step ${i} of ${TOUR_STEPS.length}`);
    fireEvent.click(screen.getByTestId("tour-next"));
    await settle();
  }
  expect(screen.getByTestId("tour-next")).toHaveTextContent("Finish");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByTestId("tour")).not.toBeInTheDocument();
});
