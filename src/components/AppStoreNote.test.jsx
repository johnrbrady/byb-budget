import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { AppStoreNote, appNoteKey } from "./AppStoreNote.jsx";

const styles = { card: {}, buttonGhost: {}, textMuted: "#666" };

afterEach(() => {
  localStorage.clear();
  delete window.Capacitor;
});

test("the web version says there's an iPhone app, that it isn't needed, and that support is welcome", () => {
  render(<AppStoreNote userId="u-1" styles={styles} />);
  const note = screen.getByTestId("app-store-note");
  expect(note).toHaveTextContent("BYB! is now on iPhone");
  expect(note).toHaveTextContent("You don't need it");
  expect(note).toHaveTextContent("stays free");
  expect(note).toHaveTextContent("we'd really appreciate it");
  // Same as the iPhone app's own note: no price until the subscription ships.
  expect(note).not.toHaveTextContent("$");
});

test("Got it hides the note for that person, and it stays hidden", () => {
  const { unmount } = render(<AppStoreNote userId="u-1" styles={styles} />);
  fireEvent.click(screen.getByTestId("app-store-note-dismiss"));
  expect(screen.queryByTestId("app-store-note")).not.toBeInTheDocument();
  expect(localStorage.getItem(appNoteKey("u-1"))).toBe("1");
  unmount();
  render(<AppStoreNote userId="u-1" styles={styles} />);
  expect(screen.queryByTestId("app-store-note")).not.toBeInTheDocument();
  // Someone else on the same browser still sees it once.
  render(<AppStoreNote userId="u-2" styles={styles} />);
  expect(screen.getByTestId("app-store-note")).toBeInTheDocument();
});

test("the iPhone app never shows it", () => {
  window.Capacitor = { isNativePlatform: () => true };
  render(<AppStoreNote userId="u-1" styles={styles} />);
  expect(screen.queryByTestId("app-store-note")).not.toBeInTheDocument();
});
