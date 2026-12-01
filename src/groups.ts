import type { App } from "obsidian";
import type { TodoGroup } from "./types";

export const DEFAULT_GROUP_PATH = "todo.md";

/** The first free vault path among `todo.md`, `todo 2.md`, `todo 3.md`, ... (ignoring case). */
export function defaultGroupPath(app: App) {
  const taken = new Set(app.vault.getAllLoadedFiles().map((f) => f.path.toLowerCase()));
  for (let n = 1; ; n++) {
    const path = n === 1 ? DEFAULT_GROUP_PATH : `todo ${n}.md`;
    if (!taken.has(path)) return path;
  }
}

export function groupName(group: TodoGroup) {
  return group.alias?.trim() || (group.path.split("/").pop() ?? group.path).replace(/\.md$/i, "");
}

/** Items by the group (path) they belong to; each list keeps the order of `items`. */
export function groupByPath<T extends { group: string }>(items: T[]) {
  const byGroup = new Map<string, T[]>();
  for (const item of items) {
    const bucket = byGroup.get(item.group);
    if (bucket) bucket.push(item);
    else byGroup.set(item.group, [item]);
  }
  return byGroup;
}
