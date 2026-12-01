import { describe, expect, it } from "vitest";
import { defaultGroupPath, groupByPath, groupName } from "../src/groups";
import { FakeVault } from "./obsidian-stub";

describe("groupName", () => {
  it("uses the alias, trimmed", () => expect(groupName({ path: "x/y.md", alias: "  Home " })).toBe("Home"));
  it("falls back to the file name without extension", () => {
    expect(groupName({ path: "Projects/Home.md" })).toBe("Home");
    expect(groupName({ path: "todo.MD" })).toBe("todo");
  });
  it("ignores a blank alias", () => expect(groupName({ path: "a.md", alias: "   " })).toBe("a"));
});

describe("defaultGroupPath", () => {
  const app = (...paths: string[]) => {
    const vault = new FakeVault();
    paths.forEach((p) => vault.files.set(p, ""));
    return { vault } as never;
  };

  it("is todo.md in an empty vault", () => expect(defaultGroupPath(app())).toBe("todo.md"));
  it("takes the next free number, ignoring case", () => {
    expect(defaultGroupPath(app("Todo.md"))).toBe("todo 2.md");
    expect(defaultGroupPath(app("todo.md", "TODO 2.md"))).toBe("todo 3.md");
  });
  it("also avoids a folder with that name", () => {
    const vault = new FakeVault();
    vault.folders.add("todo.md");
    expect(defaultGroupPath({ vault } as never)).toBe("todo 2.md");
  });
});

describe("groupByPath", () => {
  it("buckets by group and keeps the order", () => {
    const items = [
      { group: "b", n: 1 },
      { group: "a", n: 2 },
      { group: "b", n: 3 },
    ];
    const byGroup = groupByPath(items);
    expect([...byGroup.keys()]).toEqual(["b", "a"]);
    expect(byGroup.get("b")?.map((i) => i.n)).toEqual([1, 3]);
  });
  it("is empty for no items", () => expect(groupByPath([]).size).toBe(0));
});
