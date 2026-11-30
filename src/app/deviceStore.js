// ─────────────────────────────────────────────────────────────────────────────
// Keeps the "just this phone" budget on the device.
//
// On the iPhone: a JSON file in the app's private Library folder, which iOS
// includes in the phone's own iCloud/computer backups and never clears to save
// space. Each save writes a new file first and keeps the previous one as
// byb-budget.previous.json, so a save cut off half way can never leave the
// person with nothing.
//
// In a browser (development and tests): localStorage under the same names.
// ─────────────────────────────────────────────────────────────────────────────

const FILE = "byb-budget.json";
const PREVIOUS = "byb-budget.previous.json";
const PENDING = "byb-budget.saving.json";

function parse(text) {
  if (!text) return null;
  try {
    const doc = JSON.parse(text);
    return doc && typeof doc === "object" && !Array.isArray(doc) ? doc : null;
  } catch {
    return null;
  }
}

export function createBrowserStore(storage = globalThis.localStorage) {
  return {
    async load() {
      return parse(storage.getItem(FILE)) || parse(storage.getItem(PREVIOUS));
    },
    async save(doc) {
      const current = storage.getItem(FILE);
      if (current) storage.setItem(PREVIOUS, current);
      storage.setItem(FILE, JSON.stringify(doc));
    },
    async clear() {
      storage.removeItem(FILE);
      storage.removeItem(PREVIOUS);
    },
  };
}

export async function createNativeStore() {
  const { Filesystem, Directory, Encoding } = await import("@capacitor/filesystem");
  const directory = Directory.Library;
  const read = async (path) => {
    try {
      const { data } = await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 });
      return parse(data);
    } catch {
      return null;
    }
  };
  const exists = async (path) => {
    try { await Filesystem.stat({ path, directory }); return true; } catch { return false; }
  };
  return {
    async load() {
      return (await read(FILE)) || (await read(PREVIOUS));
    },
    async save(doc) {
      await Filesystem.writeFile({ path: PENDING, directory, data: JSON.stringify(doc), encoding: Encoding.UTF8 });
      if (await exists(FILE)) {
        if (await exists(PREVIOUS)) await Filesystem.deleteFile({ path: PREVIOUS, directory });
        await Filesystem.rename({ from: FILE, to: PREVIOUS, directory, toDirectory: directory });
      }
      await Filesystem.rename({ from: PENDING, to: FILE, directory, toDirectory: directory });
    },
    async clear() {
      for (const path of [FILE, PREVIOUS, PENDING]) {
        if (await exists(path)) await Filesystem.deleteFile({ path, directory });
      }
    },
  };
}

export function isNativeApp() {
  return Boolean(globalThis.Capacitor?.isNativePlatform?.());
}

export async function createDeviceStore() {
  return isNativeApp() ? createNativeStore() : createBrowserStore();
}
