import { createContext, useContext } from "react";

// Present only in the phone app (see AppShell.jsx). On the web it is null, so
// any screen that reads it shows exactly what it always has.
//
// Shape: {
//   connection: { mode: "phone" } | { mode: "server", url },
//   appVersion: string,
//   changeConnection(): void,            // back to the start screen
//   saveBackup(): Promise<"shared" | "cancelled" | "downloaded">, // phone mode
//   restoreBackup(file): Promise<{ok, error?}>, // phone mode
//   startMoveToServer(): void,           // phone mode
//   lock: { available: boolean, label: string, enabled: boolean, setEnabled(on): Promise<{ok, error?}> },
//   openTailscaleGuide(): void,
// }
export const AppContext = createContext(null);

export function useAppContext() {
  return useContext(AppContext);
}
