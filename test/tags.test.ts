import { describe, expect, it } from "vitest";
import { defaultTagColor, hslToHex, joinTags, normalizeTags, parseInput, sameTags, splitTags, tagHue } from "../src/tags";

describe("parseInput", () => {
  it("splits title and tags", () => {
    expect(parseInput("buy milk @home @shop")).toEqual({ title: "buy milk", tags: ["home", "shop"] });
  });
  it("finds tags anywhere in the line", () => {
    expect(parseInput("@home buy @shop milk")).toEqual({ title: "buy milk", tags: ["home", "shop"] });
  });
  it("leaves e-mail addresses alone", () => {
    expect(parseInput("mail me@example.com")).toEqual({ title: "mail me@example.com", tags: [] });
  });
  it("does not treat an @word before a closing bracket or backtick as a tag", () => {
    expect(parseInput("see [x](@y)").tags).toEqual([]);
    expect(parseInput("run `ls @x`").tags).toEqual([]);
  });
  it("drops duplicate tags case-insensitively, keeping the first spelling", () => {
    expect(parseInput("a @Home @home").tags).toEqual(["Home"]);
  });
  it("handles long whitespace runs quickly", () => {
    const start = Date.now();
    parseInput(`a${" ".repeat(50_000)}b`);
    expect(Date.now() - start).toBeLessThan(500);
  });
});

describe("splitTags", () => {
  it("keeps a line made only of tags as its title", () => {
    expect(splitTags("@home")).toEqual({ title: "@home", tags: [] });
  });
});

describe("joinTags / sameTags / normalizeTags", () => {
  it("round-trips", () => {
    expect(parseInput(joinTags("title", ["a", "b"]))).toEqual({ title: "title", tags: ["a", "b"] });
  });
  it("joins without tags", () => expect(joinTags("title", [])).toBe("title"));
  it("compares case-insensitively and in order", () => {
    expect(sameTags(["A"], ["a"])).toBe(true);
    expect(sameTags(["a", "b"], ["b", "a"])).toBe(false);
  });
  it("drops empties", () => expect(normalizeTags([" ", "a", ""])).toEqual(["a"]));
});

describe("colors", () => {
  it("derives a stable hue in range", () => {
    expect(tagHue("Home")).toBe(tagHue("home"));
    expect(tagHue("x")).toBeGreaterThanOrEqual(0);
    expect(tagHue("x")).toBeLessThan(360);
  });
  it("converts hsl to hex", () => {
    expect(hslToHex(0, 100, 50)).toBe("#ff0000");
    expect(hslToHex(120, 100, 50)).toBe("#00ff00");
    expect(defaultTagColor("x", true)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
