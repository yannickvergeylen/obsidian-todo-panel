export const VIEW_TYPE = "todo-panel";

/** The error when a write finds its todo's line changed; the panel redraws from the files after it. */
export const STALE = "That todo changed in its file; the list was refreshed, try again.";

/** A group is a markdown file holding its todos as checkbox lines. */
export interface TodoGroup {
  path: string;
  /** Display name; defaults to the file name. */
  alias?: string;
  /** Whether the group is collapsed in the panel; remembered across restarts. */
  collapsed?: boolean;
}

export interface TodoSettings {
  /** Group files, in display order; there is always at least one. */
  groups: TodoGroup[];
  /** Whether todos can carry `@tags`. */
  tags: boolean;
  /** Chosen tag colors as `#rrggbb`, keyed by lowercase tag; other tags get a color derived from their name. */
  tagColors: Record<string, string>;
  /** Whether the panel shows a button at the top that opens these settings. */
  showSettingsButton: boolean;
}

export interface Todo {
  id: string;
  title: string;
  done: boolean;
  tags: string[];
  /** Path of the group file holding the todo. */
  group: string;
  /** The todo's line exactly as listed; writes check it to detect outdated ids. */
  raw: string;
}

/** Enough of a todo to find its line: where it was listed and what it said. */
export type TodoRef = Pick<Todo, "id" | "raw" | "group">;

export interface TodoStore {
  list(): Promise<Todo[]>;
  /**
   * Adds to `group` (a group file path; the first group when omitted), right below `after` (found again by
   * its text when its line moved) or at the end when that is gone. Resolves to the new todo's line.
   */
  add(title: string, tags: string[], group?: string, after?: TodoRef): Promise<TodoRef>;
  /**
   * The todo as it is now: its line may have moved since it was listed (other todos added or removed
   * above), so it is found again by its text, nearest line first. Null when it is gone or changed.
   */
  refresh(todo: Todo): Promise<Todo | null>;
  /** Changes the given fields in one write; resolves to the todo's new line text (its new `raw`). */
  update(todo: Todo, changes: { title?: string; tags?: string[] }): Promise<string>;
  setDone(todo: Todo, done: boolean): Promise<void>;
  remove(todo: Todo): Promise<void>;
  /** Persists a new order; `todos` lists every todo in display order. */
  reorder(todos: Todo[]): Promise<void>;
  /** Moves a todo into another group, before `before` (null: at the end). */
  move(todo: Todo, group: string, before: Todo | null): Promise<void>;
  /** Whether a change to this path affects the list. */
  isRelevant(path: string): boolean;
}
