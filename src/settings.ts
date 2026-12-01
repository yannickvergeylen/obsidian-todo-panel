import { normalizePath } from "obsidian";
import type { TodoGroup, TodoSettings } from "./types";

/** What `data.json` may contain, including fields of older versions; nothing in it is trusted. */
interface StoredData {
  groups?: unknown;
  tags?: unknown;
  tagColors?: unknown;
  showSettingsButton?: unknown;
  /** Older versions: a single todo file, and a mode that could be "tags". */
  markdownFile?: unknown;
  organize?: unknown;
}

/**
 * Settings from stored data, upgrading older versions (single `markdownFile`, `organize`, Base `mode`) and
 * dropping what is invalid. `defaultPath` names the first group when there is none. `changed` is whether
 * the result should be saved back; `addedDefault` whether the first group was made up here.
 */
export function readSettings(stored: unknown, defaultPath: () => string) {
  const data: StoredData = typeof stored === "object" && stored !== null ? stored : {};
  const hasGroups = Array.isArray(data.groups);
  const entries: unknown[] = hasGroups
    ? (data.groups as unknown[])
    : typeof data.markdownFile === "string"
      ? [{ path: data.markdownFile }]
      : [];

  const groups: TodoGroup[] = [];
  for (const entry of entries) {
    if (typeof entry !== "object" || entry === null) continue;
    const { path: rawPath, alias, collapsed } = entry as Partial<Record<keyof TodoGroup, unknown>>;
    if (typeof rawPath !== "string" || !rawPath.trim()) continue;
    const path = normalizePath(rawPath);
    // Duplicate paths would give duplicate todo ids.
    if (groups.some((g) => g.path === path)) continue;
    groups.push({
      path,
      alias: typeof alias === "string" ? alias : undefined,
      collapsed: collapsed === true ? true : undefined,
    });
  }
  // Groups are always on: make sure there is a first one.
  const addedDefault = !groups.length;
  // Only the name is chosen here; the file is created when the first todo is added.
  if (addedDefault) groups.push({ path: defaultPath() });

  // No prototype, so tags named like `constructor` or `__proto__` are ordinary keys.
  const tagColors: Record<string, string> = Object.create(null) as Record<string, string>;
  if (typeof data.tagColors === "object" && data.tagColors !== null) {
    for (const [tag, color] of Object.entries(data.tagColors)) {
      if (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)) tagColors[tag.toLowerCase()] = color;
    }
  }

  const settings: TodoSettings = {
    tags: typeof data.tags === "boolean" ? data.tags : data.organize === "tags",
    tagColors,
    showSettingsButton: data.showSettingsButton === true,
    groups,
  };
  return { settings, addedDefault, changed: !hasGroups || addedDefault || groups.length !== entries.length };
}
