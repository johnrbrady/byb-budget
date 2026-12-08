import { shareBackup } from "./backup.js";

// Review 8 Dec 2026: on the iPhone, closing the share sheet without choosing
// where to keep the backup was reported as a failed backup.
jest.mock("./deviceStore.js", () => ({ ...jest.requireActual("./deviceStore.js"), isNativeApp: () => true }));
jest.mock("@capacitor/filesystem", () => ({
  Directory: { Cache: "CACHE" },
  Encoding: { UTF8: "utf8" },
  Filesystem: { writeFile: jest.fn(() => Promise.resolve({ uri: "file:///cache/backup.json" })) },
}));
const mockShare = jest.fn();
jest.mock("@capacitor/share", () => ({ Share: { share: (...args) => mockShare(...args) } }));

describe("shareBackup on the iPhone", () => {
  test("says it was shared when a place was chosen", async () => {
    mockShare.mockResolvedValueOnce({});
    await expect(shareBackup({ format: "test" })).resolves.toBe("shared");
  });

  test("says it was cancelled when the share sheet was closed", async () => {
    mockShare.mockRejectedValueOnce(new Error("Share canceled"));
    await expect(shareBackup({ format: "test" })).resolves.toBe("cancelled");
  });

  test("passes any other failure on", async () => {
    mockShare.mockRejectedValueOnce(new Error("No space left"));
    await expect(shareBackup({ format: "test" })).rejects.toThrow("No space left");
  });
});
