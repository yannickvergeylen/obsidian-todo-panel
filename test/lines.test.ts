import { describe, expect, it } from "vitest";
import { appendLine, locate, makeId, nearestMatch, parseId } from "../src/lines";

describe("ids", () => {
  it("round-trips a path with colons", () => {
    expect(parseId(makeId("Notes: today/todo.md", 12))).toEqual({ path: "Notes: today/todo.md", line: 12 });
  });
});

describe("locate", () => {
  const lines = ["a", "b", "a", "c", "a"];
  it("prefers the listed line", () => expect(locate(lines, 2, "a")).toBe(2));
  it("finds the nearest equal line", () => {
    expect(locate(lines, 3, "a")).toBe(2);
    expect(locate(lines, 1, "c")).toBe(3);
  });
  it("prefers the earlier line on a tie", () => expect(locate(["a", "x", "a"], 1, "a")).toBe(0));
  it("copes with a line number outside the file", () => {
    expect(locate(lines, 40, "c")).toBe(3);
    expect(locate(lines, -3, "b")).toBe(1);
  });
  it("is -1 when the text is gone", () => expect(locate(lines, 0, "z")).toBe(-1));
});

describe("nearestMatch", () => {
  const todo = (line: number, raw: string) => ({ id: makeId("a.md", line), raw, group: "a.md" });
  const todos = [todo(0, "- [ ] x"), todo(3, "- [ ] y"), todo(6, "- [ ] x")];

  it("finds the same text nearest to where the reference was listed", () => {
    expect(nearestMatch(todos, todo(5, "- [ ] x"))).toBe(todos[2]);
    expect(nearestMatch(todos, todo(1, "- [ ] x"))).toBe(todos[0]);
  });
  it("prefers the earlier todo on a tie", () => expect(nearestMatch(todos, todo(3, "- [ ] x"))).toBe(todos[0]));
  it("is undefined when no todo reads the same", () => expect(nearestMatch(todos, todo(0, "- [ ] z"))).toBeUndefined());
  it("agrees with `locate`", () => {
    const raws = ["- [ ] x", "t", "t", "- [ ] y", "t", "t", "- [ ] x"];
    for (let line = 0; line < raws.length; line++) {
      const found = nearestMatch(todos, todo(line, "- [ ] x"));
      expect(parseId(found!.id).line).toBe(locate(raws, line, "- [ ] x"));
    }
  });
});

describe("appendLine", () => {
  it("fills an empty file", () => {
    expect(appendLine("", "- [ ] a")).toEqual({ data: "- [ ] a\n", line: 0, raw: "- [ ] a" });
  });
  it("adds to a file that ends with a newline", () => {
    expect(appendLine("x\n", "- [ ] a")).toEqual({ data: "x\n- [ ] a\n", line: 1, raw: "- [ ] a" });
  });
  it("starts a new line after a file that does not end with one", () => {
    expect(appendLine("x", "- [ ] a")).toEqual({ data: "x\n- [ ] a\n", line: 1, raw: "- [ ] a" });
  });
  it("follows CRLF, also for a last line without a newline", () => {
    expect(appendLine("x\r\n", "- [ ] a")).toEqual({ data: "x\r\n- [ ] a\r\n", line: 1, raw: "- [ ] a\r" });
    expect(appendLine("x\r\ny", "- [ ] a")).toEqual({ data: "x\r\ny\r\n- [ ] a\r\n", line: 2, raw: "- [ ] a\r" });
  });
  it("reports a line number that holds the new text", () => {
    for (const data of ["", "x", "x\n", "x\r\ny\r\n", "\n\n"]) {
      const { data: next, line, raw } = appendLine(data, "- [ ] a");
      expect(next.split("\n")[line]).toBe(raw);
    }
  });
});
