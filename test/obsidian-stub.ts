/** Just enough of Obsidian for the tests: a vault with its files in memory, and `normalizePath`. */
export class TFile {
  constructor(public path: string) {}
}

export class FakeVault {
  files = new Map<string, string>();
  folders = new Set<string>();
  /** How many times a file was written through `process` or `create`, to assert that nothing was written. */
  writes = 0;

  getAbstractFileByPath(path: string) {
    if (this.files.has(path)) return new TFile(path);
    return this.folders.has(path) ? { path } : null;
  }
  getAllLoadedFiles() {
    return [...this.files.keys(), ...this.folders].map((path) => ({ path }));
  }
  async cachedRead(file: TFile) {
    return this.files.get(file.path) ?? "";
  }
  read = this.cachedRead;
  async process(file: TFile, fn: (data: string) => string) {
    const next = fn(this.files.get(file.path) ?? "");
    this.writes++;
    this.files.set(file.path, next);
    return next;
  }
  async create(path: string, data: string) {
    // Yields first, like a real write, so two creates of one path both get to the check.
    await Promise.resolve();
    if (this.files.has(path)) throw new Error("File already exists.");
    this.writes++;
    this.files.set(path, data);
    return new TFile(path);
  }
  async createFolder(path: string) {
    this.folders.add(path);
  }
}

/** Like Obsidian's: backslashes become slashes, repeated slashes collapse, no leading or trailing slash. */
export const normalizePath = (path: string) =>
  path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
