import { describe, expect, it } from "vitest";
import { readSettings } from "../src/settings";

const read = (stored: unknown) => readSettings(stored, () => "todo.md");

describe("readSettings", () => {
  it("sets up the default group on first run, and asks to save it", () => {
    const { settings, changed } = read(null);
    expect(settings).toMatchObject({ groups: [{ path: "todo.md" }], tags: false, showSettingsButton: false });
    expect(changed).toBe(true);
  });
  it("only names the default group when it is needed", () => {
    let calls = 0;
    readSettings({ groups: [{ path: "a.md" }] }, () => `n${++calls}.md`);
    expect(calls).toBe(0);
  });
  it("keeps valid settings as they are", () => {
    const stored = {
      groups: [{ path: "a.md", alias: "A", collapsed: true }, { path: "dir/b.md" }],
      tags: true,
      tagColors: { home: "#aabbcc" },
      showSettingsButton: true,
    };
    const { settings, changed } = read(stored);
    expect(settings.groups).toEqual([
      { path: "a.md", alias: "A", collapsed: true },
      { path: "dir/b.md", alias: undefined, collapsed: undefined },
    ]);
    expect(settings).toMatchObject({ tags: true, showSettingsButton: true });
    expect(settings.tagColors.home).toBe("#aabbcc");
    expect(changed).toBe(false);
  });
  it("upgrades a single markdownFile to the first group", () => {
    const { settings, changed } = read({ markdownFile: "Old/todo.md" });
    expect(settings.groups.map((g) => g.path)).toEqual(["Old/todo.md"]);
    expect(changed).toBe(true);
  });
  it("turns the old `organize: tags` into the Tags setting, unless Tags is stored", () => {
    expect(read({ organize: "tags" }).settings.tags).toBe(true);
    expect(read({ organize: "tags", tags: false }).settings.tags).toBe(false);
    expect(read({ organize: "base" }).settings.tags).toBe(false);
  });
  it("drops invalid and duplicate groups, and asks to save the cleanup", () => {
    const { settings, changed } = read({
      groups: [null, "x", { path: 3 }, { path: "  " }, { path: "a.md" }, { path: "/a.md" }, { path: "b.md" }],
    });
    expect(settings.groups.map((g) => g.path)).toEqual(["a.md", "b.md"]);
    expect(changed).toBe(true);
  });
  it("falls back to the default group when no stored group is valid", () => {
    expect(read({ groups: [{ path: "" }] }).settings.groups.map((g) => g.path)).toEqual(["todo.md"]);
  });
  it("keeps only #rrggbb tag colors, under lowercase keys without a prototype", () => {
    const { settings } = read({ tagColors: { Home: "#AABBCC", bad: "red", short: "#abc", n: 5, __proto__x: "#000000" } });
    expect(Object.keys(settings.tagColors).sort()).toEqual(["__proto__x", "home"]);
    expect(Object.getPrototypeOf(settings.tagColors)).toBeNull();
  });
  it("treats a tag named like a prototype key as an ordinary one", () => {
    const stored = JSON.parse('{"tagColors":{"__proto__":"#112233","constructor":"#445566"}}');
    const { settings } = read(stored);
    expect(Object.keys(settings.tagColors).sort()).toEqual(["__proto__", "constructor"]);
    expect(settings.tagColors.constructor).toBe("#445566");
  });
  it("copes with data that is not an object", () => {
    for (const stored of [undefined, "text", 5, []]) expect(read(stored).settings.groups).toHaveLength(1);
  });
});
