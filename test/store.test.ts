import { beforeEach, describe, expect, it } from "vitest";
import { MarkdownStore } from "../src/MarkdownStore";
import { FakeVault } from "./obsidian-stub";

let vault: FakeVault;
let store: MarkdownStore;

const make = (groups = ["a.md"], tags = true) => {
  store = new MarkdownStore({ vault } as never, groups, tags);
};
const read = (path = "a.md") => vault.files.get(path);

beforeEach(() => {
  vault = new FakeVault();
  make();
});

describe("list", () => {
  it("reads task lines only, with line-based ids", async () => {
    vault.files.set("a.md", "# Title\n- [ ] one @x\n* [x] two\ntext\n");
    const todos = await store.list();
    expect(todos.map((t) => [t.id, t.title, t.done, t.tags])).toEqual([
      ["a.md:1", "one", false, ["x"]],
      ["a.md:2", "two", true, []],
    ]);
  });
  it("skips missing files and keeps CRLF out of titles", async () => {
    make(["missing.md", "a.md"]);
    vault.files.set("a.md", "- [ ] one\r\n");
    const todos = await store.list();
    expect(todos).toHaveLength(1);
    expect(todos[0].title).toBe("one");
  });
  it("keeps tags in the title when tags are off", async () => {
    make(["a.md"], false);
    vault.files.set("a.md", "- [ ] one @x\n");
    expect((await store.list())[0]).toMatchObject({ title: "one @x", tags: [] });
  });
  it("lists the groups in order, with the group on each todo", async () => {
    make(["b.md", "a.md"]);
    vault.files.set("a.md", "- [ ] from a\n");
    vault.files.set("b.md", "- [ ] from b\n");
    expect((await store.list()).map((t) => [t.group, t.id])).toEqual([
      ["b.md", "b.md:0"],
      ["a.md", "a.md:0"],
    ]);
  });
  it("counts indented, starred and fenced task lines, and ignores look-alikes", async () => {
    vault.files.set("a.md", "  - [ ] nested\n```\n- [X] fenced\n```\n-[ ] no space\n- [] empty box\n- [ ]no space after\n- [~] other\n");
    const todos = await store.list();
    expect(todos.map((t) => [t.title, t.done])).toEqual([
      ["nested", false],
      ["fenced", true],
    ]);
  });
  it("keeps U+2028 in the title and the raw line as read", async () => {
    vault.files.set("a.md", "- [ ] one\u2028two\r\n");
    expect((await store.list())[0]).toMatchObject({ title: "one\u2028two", raw: "- [ ] one\u2028two\r" });
  });
  it("makes ids from the path, so a path with a colon works", async () => {
    make(["Notes: today.md"]);
    vault.files.set("Notes: today.md", "x\n- [ ] one\n");
    const [todo] = await store.list();
    expect(todo.id).toBe("Notes: today.md:1");
    await store.setDone(todo, true);
    expect(read("Notes: today.md")).toBe("x\n- [x] one\n");
  });
});

describe("isRelevant", () => {
  it("is true for group files only", () => {
    make(["a.md", "dir/b.md"]);
    expect(store.isRelevant("dir/b.md")).toBe(true);
    expect(store.isRelevant("c.md")).toBe(false);
  });
});

describe("add", () => {
  it("creates the file and its folder", async () => {
    make(["dir/new.md"]);
    await store.add("one", ["t"]);
    expect(vault.files.get("dir/new.md")).toBe("- [ ] one @t\n");
    expect(vault.folders.has("dir")).toBe(true);
  });
  it("appends after a file without a trailing newline", async () => {
    vault.files.set("a.md", "text");
    const ref = await store.add("one", []);
    expect(vault.files.get("a.md")).toBe("text\n- [ ] one\n");
    expect(ref.id).toBe("a.md:1");
  });
  it("follows CRLF", async () => {
    vault.files.set("a.md", "- [ ] a\r\n");
    await store.add("b", []);
    expect(vault.files.get("a.md")).toBe("- [ ] a\r\n- [ ] b\r\n");
  });
  it("inserts below `after`, found again when its line moved", async () => {
    vault.files.set("a.md", "- [ ] a\n- [ ] b\n");
    const [a] = await store.list();
    vault.files.set("a.md", "new line\n- [ ] a\n- [ ] b\n");
    await store.add("c", [], "a.md", a);
    expect(vault.files.get("a.md")).toBe("new line\n- [ ] a\n- [ ] c\n- [ ] b\n");
  });
  it("writes only the title when tags are off", async () => {
    make(["a.md"], false);
    await store.add("one @x", ["ignored"]);
    expect(read()).toBe("- [ ] one @x\n");
  });
  it("adds to the given group, not the first", async () => {
    make(["a.md", "b.md"]);
    await store.add("one", [], "b.md");
    expect(read("a.md")).toBeUndefined();
    expect(read("b.md")).toBe("- [ ] one\n");
  });
  it("ignores `after` from another group", async () => {
    make(["a.md", "b.md"]);
    vault.files.set("a.md", "- [ ] a\n");
    vault.files.set("b.md", "- [ ] b1\n- [ ] b2\n");
    const [a] = await store.list();
    await store.add("c", [], "b.md", a);
    expect(read("b.md")).toBe("- [ ] b1\n- [ ] b2\n- [ ] c\n");
  });
  it("gives the new line the ending of the line above it", async () => {
    vault.files.set("a.md", "- [ ] a\r\n- [ ] b\r\n");
    const [a] = await store.list();
    const ref = await store.add("c", [], "a.md", a);
    expect(read()).toBe("- [ ] a\r\n- [ ] c\r\n- [ ] b\r\n");
    expect(ref).toEqual({ id: "a.md:1", raw: "- [ ] c\r", group: "a.md" });
  });
  it("returns a reference that finds the new line again", async () => {
    vault.files.set("a.md", "- [ ] a\n");
    const ref = await store.add("b", []);
    const next = await store.add("c", [], "a.md", ref);
    expect(read()).toBe("- [ ] a\n- [ ] b\n- [ ] c\n");
    expect(next.id).toBe("a.md:2");
  });
  it("creates a file once for adds that race", async () => {
    await Promise.all([store.add("one", []), store.add("two", [])]);
    expect(read()?.split("\n").sort()).toEqual(["", "- [ ] one", "- [ ] two"]);
  });
  it("falls back to the end when `after` is gone", async () => {
    vault.files.set("a.md", "- [ ] a\n");
    const [a] = await store.list();
    vault.files.set("a.md", "- [ ] z\n");
    await store.add("c", [], "a.md", a);
    expect(vault.files.get("a.md")).toBe("- [ ] z\n- [ ] c\n");
  });
});

describe("edit", () => {
  beforeEach(() => vault.files.set("a.md", "- [ ] a @x\n- [ ] b\n"));

  it("updates title and keeps tags", async () => {
    const [a] = await store.list();
    await store.update(a, { title: "A" });
    expect(vault.files.get("a.md")).toBe("- [ ] A @x\n- [ ] b\n");
  });
  it("toggles done and removes", async () => {
    const [a, b] = await store.list();
    await store.setDone(a, true);
    await store.remove(b);
    expect(vault.files.get("a.md")).toBe("- [x] a @x\n");
  });
  it("updates tags only, keeping the title", async () => {
    const [a] = await store.list();
    await store.update(a, { tags: ["y", "z"] });
    expect(read()).toBe("- [ ] a @y @z\n- [ ] b\n");
  });
  it("removes all tags with an empty list", async () => {
    const [a] = await store.list();
    await store.update(a, { tags: [] });
    expect(read()).toBe("- [ ] a\n- [ ] b\n");
  });
  it("leaves the text alone when tags are off", async () => {
    make(["a.md"], false);
    const [a] = await store.list();
    await store.update(a, { title: "A", tags: ["ignored"] });
    expect(read()).toBe("- [ ] A\n- [ ] b\n");
  });
  it("resolves to the new line text, to use as `raw` for the next change", async () => {
    const [a] = await store.list();
    const raw = await store.update(a, { title: "A" });
    expect(raw).toBe("- [ ] A @x");
    await store.setDone({ ...a, raw }, true);
    expect(read()).toBe("- [x] A @x\n- [ ] b\n");
  });
  it("keeps the CRLF, the checkbox and the indent", async () => {
    vault.files.set("a.md", "  * [x] a\r\n");
    const [a] = await store.list();
    await store.update(a, { title: "A" });
    expect(read()).toBe("  * [x] A\r\n");
    await store.setDone({ ...a, raw: "  * [x] A\r" }, false);
    expect(read()).toBe("  * [ ] A\r\n");
  });
  it("unchecks a done todo", async () => {
    vault.files.set("a.md", "- [X] a\n");
    const [a] = await store.list();
    await store.setDone(a, false);
    expect(read()).toBe("- [ ] a\n");
  });
  it("fails on a deleted file instead of creating it", async () => {
    const [a] = await store.list();
    vault.files.delete("a.md");
    await expect(store.remove(a)).rejects.toThrow(/no longer exists/);
    expect(vault.files.has("a.md")).toBe(false);
  });
  it("refuses a write on a changed line", async () => {
    const [a] = await store.list();
    vault.files.set("a.md", "- [ ] changed\n- [ ] b\n");
    await expect(store.setDone(a, true)).rejects.toThrow(/changed/);
    expect(vault.files.get("a.md")).toBe("- [ ] changed\n- [ ] b\n");
  });
  it("refresh finds a moved todo, or null", async () => {
    const [, b] = await store.list();
    vault.files.set("a.md", "x\n- [ ] a @x\n- [ ] b\n");
    expect((await store.refresh(b))?.id).toBe("a.md:2");
    vault.files.set("a.md", "");
    expect(await store.refresh(b)).toBeNull();
  });
  it("refresh keeps the other fields and is null for a missing file", async () => {
    const [a] = await store.list();
    expect(await store.refresh(a)).toEqual(a);
    vault.files.delete("a.md");
    expect(await store.refresh(a)).toBeNull();
  });
});

describe("reorder", () => {
  it("swaps task lines and leaves other lines in place", async () => {
    vault.files.set("a.md", "- [ ] a\ntext\n- [ ] b\n- [ ] c\n");
    const [a, b, c] = await store.list();
    await store.reorder([c, a, b]);
    expect(vault.files.get("a.md")).toBe("- [ ] c\ntext\n- [ ] a\n- [ ] b\n");
  });
  it("does not write when nothing moved", async () => {
    vault.files.set("a.md", "- [ ] a\n- [ ] b\n");
    const todos = await store.list();
    await store.reorder(todos);
    expect(vault.writes).toBe(0);
  });
  it("reorders each file on its own and writes only the ones that changed", async () => {
    make(["a.md", "b.md"]);
    vault.files.set("a.md", "- [ ] a1\n- [ ] a2\n");
    vault.files.set("b.md", "- [ ] b1\n- [ ] b2\n");
    const [a1, a2, b1, b2] = await store.list();
    await store.reorder([a1, a2, b2, b1]);
    expect(read("a.md")).toBe("- [ ] a1\n- [ ] a2\n");
    expect(read("b.md")).toBe("- [ ] b2\n- [ ] b1\n");
    expect(vault.writes).toBe(1);
  });
  it("keeps CRLF", async () => {
    vault.files.set("a.md", "- [ ] a\r\n- [ ] b\r\n");
    const [a, b] = await store.list();
    await store.reorder([b, a]);
    expect(read()).toBe("- [ ] b\r\n- [ ] a\r\n");
  });
  it("refuses when a line changed meanwhile, writing nothing", async () => {
    vault.files.set("a.md", "- [ ] a\n- [ ] b\n");
    const [a, b] = await store.list();
    vault.files.set("a.md", "- [ ] a\n- [ ] changed\n");
    await expect(store.reorder([b, a])).rejects.toThrow(/changed/);
    expect(read()).toBe("- [ ] a\n- [ ] changed\n");
  });
});

describe("move", () => {
  beforeEach(() => {
    make(["a.md", "b.md"]);
    vault.files.set("a.md", "- [ ] a\n- [ ] b\n");
    vault.files.set("b.md", "- [ ] z\n");
  });
  it("moves to the end", async () => {
    const [a] = await store.list();
    await store.move(a, "b.md", null);
    expect(vault.files.get("a.md")).toBe("- [ ] b\n");
    expect(vault.files.get("b.md")).toBe("- [ ] z\n- [ ] a\n");
  });
  it("moves before another todo", async () => {
    const todos = await store.list();
    await store.move(todos[0], "b.md", todos[2]);
    expect(vault.files.get("b.md")).toBe("- [ ] a\n- [ ] z\n");
  });
  it("moves to a file that does not exist yet", async () => {
    const [a] = await store.list();
    await store.move(a, "new/c.md", null);
    expect(read("new/c.md")).toBe("- [ ] a\n");
    expect(read()).toBe("- [ ] b\n");
  });
  it("does nothing within the same group", async () => {
    const [a] = await store.list();
    await store.move(a, "a.md", null);
    expect(vault.writes).toBe(0);
  });
  it("keeps the done state and tags, and the target's line endings", async () => {
    vault.files.set("a.md", "- [x] a @t\r\n");
    vault.files.set("b.md", "- [ ] z\n");
    const [a] = await store.list();
    await store.move(a, "b.md", null);
    expect(read("b.md")).toBe("- [ ] z\n- [x] a @t\n");
    vault.files.set("a.md", "- [ ] n\n");
    vault.files.set("b.md", "- [ ] z\r\n");
    const [n] = await store.list();
    await store.move(n, "b.md", null);
    expect(read("b.md")).toBe("- [ ] z\r\n- [ ] n\r\n");
  });
  it("adds at the end when `before` changed meanwhile", async () => {
    const todos = await store.list();
    vault.files.set("b.md", "- [ ] other\n");
    await store.move(todos[0], "b.md", todos[2]);
    expect(read("b.md")).toBe("- [ ] other\n- [ ] a\n");
  });
  it("fails without losing the todo when its line changed", async () => {
    const [a] = await store.list();
    vault.files.set("a.md", "- [ ] other\n");
    await expect(store.move(a, "b.md", null)).rejects.toThrow(/changed/);
    expect(vault.files.get("b.md")).toBe("- [ ] z\n");
    expect(vault.writes).toBe(0);
  });
});
