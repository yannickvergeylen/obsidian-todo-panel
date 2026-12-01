import { App, TFile } from "obsidian";
import { groupByPath } from "./groups";
import { appendLine, locate, makeId, parseId } from "./lines";
import { joinTags, splitTags } from "./tags";
import { STALE } from "./types";
import type { Todo, TodoRef, TodoStore } from "./types";

// The last group captures a trailing `\r`, so files with CRLF line endings work.
// The text excludes only `\r` and `\n`, so exotic separators such as U+2028 stay in the title.
const TASK_LINE = /^(\s*[-*] \[)([ xX])(\] )([^\r\n]*?)(\r?)$/;

/**
 * Markdown files (one per group) with a `- [ ] task` line per todo. Tags are
 * the `@tags` anywhere in the line (todo.txt style); with `parseTags` off they stay in the title.
 * Rewriting a line moves its tags to the end.
 *
 * Every write checks that the todo's line still reads as it did when listed
 * (`Todo.raw`), so an outdated line number can't hit another todo.
 */
export class MarkdownStore implements TodoStore {
  constructor(private app: App, private groups: string[], private parseTags: boolean) {}

  private split(text: string) {
    return this.parseTags ? splitTags(text) : { title: text, tags: [] as string[] };
  }

  isRelevant(path: string) {
    return this.groups.includes(path);
  }

  /** The group file, created (with its folder) when missing; only adding a todo should create files. */
  private async ensureFile(path: string): Promise<TFile> {
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) return existing;
    const slash = path.lastIndexOf("/");
    if (slash > 0) {
      const dir = path.slice(0, slash);
      if (!this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
    }
    try {
      return await this.app.vault.create(path, "");
    } catch (err) {
      // A concurrent call may have created it first.
      const created = this.app.vault.getAbstractFileByPath(path);
      if (created instanceof TFile) return created;
      throw err;
    }
  }

  /** The group file for changing an existing todo; never creates it. */
  private existingFile(path: string): TFile {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error(`${path} no longer exists.`);
    return file;
  }

  async list(): Promise<Todo[]> {
    // Files are read in parallel; the result keeps the group order.
    const perGroup = await Promise.all(
      this.groups.map(async (path) => {
        const file = this.app.vault.getAbstractFileByPath(path);
        return file instanceof TFile ? this.parse(path, await this.app.vault.cachedRead(file)) : [];
      })
    );
    return perGroup.flat();
  }

  private parse(path: string, text: string): Todo[] {
    const todos: Todo[] = [];
    text.split("\n").forEach((raw, i) => {
      const m = TASK_LINE.exec(raw);
      if (!m) return;
      const { title, tags } = this.split(m[4]);
      todos.push({ id: makeId(path, i), title, done: m[2] !== " ", tags, group: path, raw });
    });
    return todos;
  }

  /** Edits a file's lines in place; `fn` returns null when a todo's line no longer matches. */
  private async editLines(path: string, fn: (lines: string[]) => string[] | null) {
    const file = this.existingFile(path);
    let stale = false;
    await this.app.vault.process(file, (data) => {
      const lines = fn(data.split("\n"));
      if (!lines) {
        stale = true;
        return data;
      }
      return lines.join("\n");
    });
    if (stale) throw new Error(STALE);
  }

  /** Applies `fn` to the todo's line; returning null removes the line. Resolves to the line's new text ("" if removed). */
  private async editLine(todo: Todo, fn: (m: RegExpExecArray) => string | null) {
    const { path, line } = parseId(todo.id);
    let result = "";
    await this.editLines(path, (lines) => {
      const m = lines[line] === todo.raw ? TASK_LINE.exec(todo.raw) : null;
      if (!m) return null;
      const next = fn(m);
      if (next === null) lines.splice(line, 1);
      else lines[line] = next;
      result = next ?? "";
      return lines;
    });
    return result;
  }

  async refresh(todo: Todo): Promise<Todo | null> {
    const { path, line } = parseId(todo.id);
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return null;
    const at = locate((await this.app.vault.read(file)).split("\n"), line, todo.raw);
    return at < 0 ? null : { ...todo, id: makeId(path, at) };
  }

  async add(title: string, tags: string[], group = this.groups[0], after?: TodoRef): Promise<TodoRef> {
    const file = await this.ensureFile(group);
    const entry = `- [ ] ${this.parseTags ? joinTags(title, tags) : title}`;
    let line = 0;
    let raw = "";
    await this.app.vault.process(file, (data) => {
      if (after && after.group === group) {
        const lines = data.split("\n");
        const found = locate(lines, parseId(after.id).line, after.raw);
        if (found >= 0) {
          // The new line ends like the one above it.
          line = found + 1;
          raw = entry + (after.raw.endsWith("\r") ? "\r" : "");
          lines.splice(line, 0, raw);
          return lines.join("\n");
        }
        // The line is gone or changed (the file was edited meanwhile): add at the end instead.
      }
      const appended = appendLine(data, entry);
      ({ line, raw } = appended);
      return appended.data;
    });
    return { id: makeId(group, line), raw, group };
  }

  /** Resolves to the todo's new line text, to pass on as `Todo.raw` for follow-up changes. */
  update(todo: Todo, changes: { title?: string; tags?: string[] }) {
    return this.editLine(todo, (m) => {
      const current = this.split(m[4]);
      const title = changes.title ?? current.title;
      const tags = this.parseTags ? changes.tags ?? current.tags : [];
      return m[1] + m[2] + m[3] + joinTags(title, tags) + m[5];
    });
  }

  async setDone(todo: Todo, done: boolean) {
    await this.editLine(todo, (m) => m[1] + (done ? "x" : " ") + m[3] + m[4] + m[5]);
  }

  async remove(todo: Todo) {
    await this.editLine(todo, () => null);
  }

  /** Reorders within each file; todos never change file here (see `move`). */
  async reorder(todos: Todo[]) {
    for (const [path, order] of groupByPath(todos)) {
      const slots = order.map((t) => parseId(t.id).line).sort((a, b) => a - b);
      if (order.every((t, i) => parseId(t.id).line === slots[i])) continue;
      await this.editLines(path, (lines) => {
        if (order.some((t) => lines[parseId(t.id).line] !== t.raw)) return null;
        // Task lines keep their slots; only the tasks swap places.
        slots.forEach((slot, i) => (lines[slot] = order[i].raw));
        return lines;
      });
    }
  }

  async move(todo: Todo, group: string, before: Todo | null) {
    const from = parseId(todo.id);
    if (from.path === group) return;
    const source = this.existingFile(from.path);
    if ((await this.app.vault.read(source)).split("\n")[from.line] !== todo.raw) throw new Error(STALE);

    // Write the target first so a failure can't lose the todo.
    const target = await this.ensureFile(group);
    const text = todo.raw.replace(/\r$/, "");
    await this.app.vault.process(target, (data) => {
      if (before && before.group === group) {
        const lines = data.split("\n");
        const at = parseId(before.id).line;
        if (lines[at] === before.raw) {
          lines.splice(at, 0, text + (data.includes("\r\n") ? "\r" : ""));
          return lines.join("\n");
        }
      }
      return appendLine(data, text).data;
    });
    await this.remove(todo);
  }
}
