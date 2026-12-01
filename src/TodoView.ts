import { ItemView, Notice, WorkspaceLeaf, setIcon } from "obsidian";
import type TodoPanelPlugin from "./main";
import { PointerGuard } from "./PointerGuard";
import { groupByPath, groupName } from "./groups";
import { nearestMatch } from "./lines";
import { TAG_MARKER, joinTags, parseInput, sameTags, tagHue } from "./tags";
import { STALE, VIEW_TYPE } from "./types";
import type { Todo, TodoGroup, TodoRef } from "./types";

/** A new todo being typed. It exists only in the panel until it is saved (Enter, or leaving the field). */
interface Draft {
  group: string;
  /** The todo it goes below; the end of the group when that is gone. */
  after?: TodoRef;
  /** Text to start with: what was typed when saving failed. */
  text?: string;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
const FOCUSED_TEXT = ".todo-panel-text:focus";
const showError = (err: unknown) => new Notice(`Todo panel: ${errorMessage(err)}`);

/**
 * Enter and Esc end an edit by blurring the field; the callbacks record which of the two it was, for the
 * blur handler. Keys pressed while an IME composes are left alone.
 */
function endEditOnKeys(text: HTMLElement, onEnter: () => void, onEscape: () => void) {
  text.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      onEnter();
      text.blur();
    } else if (e.key === "Escape") {
      onEscape();
      text.blur();
    }
  });
}

function createDeleteButton(row: HTMLElement, label: string) {
  const button = row.createEl("button", {
    cls: "todo-panel-delete clickable-icon",
    attr: { "aria-label": label },
  });
  button.setText("×");
  return button;
}

function placeCaretAtEnd(el: HTMLElement) {
  const range = el.doc.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const selection = el.win.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export class TodoView extends ItemView {
  /** Id of the latest render; older, slower renders drop their result. */
  private renderId = 0;
  private draft?: Draft;
  /** Whether the next drawn draft row should get the focus. */
  private focusDraft = false;
  /** Store changes run one after the other, in the order they were started. */
  private queue: Promise<void> = Promise.resolve();
  /** A redraw was skipped because a todo had the focus; it runs when the focus leaves. */
  private stale = false;
  private pointer: PointerGuard;

  constructor(leaf: WorkspaceLeaf, private plugin: TodoPanelPlugin) {
    super(leaf);
    this.pointer = new PointerGuard(this.contentEl, () => void this.render());
  }

  getViewType() {
    return VIEW_TYPE;
  }

  getDisplayText() {
    return "Todos";
  }

  getIcon() {
    return "check-square";
  }

  async onClose() {
    this.pointer.destroy();
  }

  async onOpen() {
    const refresh = (file: { path: string }) => {
      if (this.plugin.store.isRelevant(file.path)) void this.render();
    };
    this.registerEvent(this.app.vault.on("modify", refresh));
    this.registerEvent(this.app.vault.on("create", refresh));
    this.registerEvent(this.app.vault.on("delete", refresh));
    this.registerEvent(this.app.vault.on("rename", refresh));

    this.registerDomEvent(this.contentEl, "focusout", () => {
      if (this.stale) this.renderSoon();
    });

    // A failing first render must not stop the panel from opening.
    await this.render().catch((err: unknown) => {
      showError(err);
    });
  }

  /**
   * Redraws once the focus has settled. A todo's blur fires before the focus lands on the todo that was clicked;
   * redrawing in that gap rebuilds the row about to get the focus. A render that finds a todo focused is skipped.
   */
  private renderSoon() {
    activeWindow.setTimeout(() => {
      if (this.contentEl.isConnected) void this.render();
    }, 0);
  }

  private get tagsOn() {
    return this.plugin.settings.tags;
  }

  private get groups(): TodoGroup[] {
    return this.plugin.settings.groups;
  }

  /** Only with several groups can one be collapsed or receive a drop on its header; a single group has a fixed header. */
  private get collapsible() {
    return this.groups.length > 1;
  }

  /** Tags shown (and edited) while Tags is on. */
  private visibleTags(todo: Todo) {
    return this.tagsOn ? todo.tags : [];
  }

  /** Colors a tag label: the chosen color if any, else a hue derived from the name (adapts to the theme). */
  private styleTag(el: HTMLElement, tag: string) {
    const color = this.plugin.settings.tagColors[tag.toLowerCase()];
    if (color) el.style.setProperty("--tag-color", color);
    else el.style.setProperty("--tag-hue", String(tagHue(tag)));
  }

  /** Splits typed text into title and tags; without tags `@` text is left alone. */
  private parse(text: string) {
    // Pasted line breaks would otherwise write extra lines into the file.
    const oneLine = text.replace(/\s*\n\s*/g, " ");
    if (!this.tagsOn) return { title: oneLine.trim(), tags: [] as string[] };
    return parseInput(oneLine);
  }

  /** Runs a store change after the ones started before it; on failure shows why and redraws from the files. */
  private run(change: () => Promise<unknown>): Promise<void> {
    const task = this.queue.then(async () => {
      try {
        await change();
      } catch (err) {
        showError(err);
        void this.render();
      }
    });
    this.queue = task;
    return task;
  }

  /**
   * Runs `change` on the todo as it is in its file now. Earlier changes (such as saving a new todo above it)
   * may have moved its line since the panel was drawn.
   */
  private async onCurrent(todo: Todo, change: (current: Todo) => Promise<unknown>) {
    const current = await this.plugin.store.refresh(todo);
    if (!current) throw new Error(STALE);
    await change(current);
  }

  /** Starts a new todo below `after`: a row in the panel only, written to the file when it is saved. */
  private startDraft(after: TodoRef) {
    // If the user moved on to another todo meanwhile, that one keeps the focus and no draft appears later.
    if (this.contentEl.querySelector(FOCUSED_TEXT)) return;
    this.draft = { group: after.group, after };
    this.focusDraft = true;
    void this.render();
  }

  /**
   * Whether a redraw has to wait (true), arranging for it to run later: a todo is being edited (its text must
   * not be clobbered; the redraw runs when the focus leaves) or the mouse button is down (see `PointerGuard`).
   */
  private deferIfBusy() {
    if (this.contentEl.querySelector(FOCUSED_TEXT)) {
      this.stale = true;
      return true;
    }
    if (this.pointer.isDown) {
      this.pointer.defer();
      return true;
    }
    return false;
  }

  async render() {
    const root = this.contentEl;
    const renderId = ++this.renderId;
    // Checked before reading the files too, which saves the read while a todo is being edited.
    if (this.deferIfBusy()) return;
    const todos = await this.plugin.store.list();
    // Skip when a newer render started meanwhile; the checks run again because the focus or the
    // mouse can arrive during the read.
    if (renderId !== this.renderId || this.deferIfBusy()) return;
    this.stale = false;

    root.empty();
    root.addClass("todo-panel");
    this.renderToolbar(root);

    const list = root.createDiv({ cls: "todo-panel-list" });
    this.renderGroups(list, todos);

    const draftRow = list.find(".todo-panel-item.is-draft .todo-panel-text");
    const draftGroup = this.groups.find((g) => g.path === this.draft?.group);
    if (!draftRow || (this.collapsible && draftGroup?.collapsed)) {
      // Its group is not drawn (or collapsed): drop it rather than let it appear, and take the focus, later.
      this.draft = undefined;
      this.focusDraft = false;
    } else if (this.focusDraft) {
      this.focusDraft = false;
      draftRow.focus();
    }
  }

  /**
   * Renders a group's todos, with the draft below the todo it follows. That todo is found like the store
   * finds it when the draft is saved (`nearestMatch`).
   */
  private renderRows(parent: HTMLElement, groupTodos: Todo[], todos: Todo[], group: string) {
    const draft = this.draft?.group === group ? this.draft : undefined;
    const anchor = draft?.after ? nearestMatch(groupTodos, draft.after) : undefined;
    for (const todo of groupTodos) {
      this.renderTodo(parent, todo, todos);
      if (draft && todo === anchor) this.renderDraft(parent, draft);
    }
    if (draft && !anchor) this.renderDraft(parent, draft);
    if (!groupTodos.length && !draft) parent.createDiv({ cls: "todo-panel-empty", text: "No todos yet. Click + to add one." });
  }

  /** The row above the list, holding the settings button when that is on. */
  private renderToolbar(root: HTMLElement) {
    if (!this.plugin.settings.showSettingsButton) return;
    const row = root.createDiv({ cls: "todo-panel-toolbar" });
    // Not a view header action: Obsidian hides those in sidebar panes.
    const settingsButton = row.createEl("button", {
      cls: "todo-panel-settings clickable-icon",
      attr: { "aria-label": "Open todo panel settings" },
    });
    setIcon(settingsButton, "settings");
    settingsButton.addEventListener("click", () => this.plugin.openSettings());
  }

  /** A + that starts a new todo at the end of the group, opening the group if it is collapsed. */
  private renderAddButton(parent: HTMLElement, group: TodoGroup) {
    const button = parent.createEl("button", {
      cls: "todo-panel-add clickable-icon",
      attr: { "aria-label": `Add a todo to ${groupName(group)}` },
    });
    setIcon(button, "plus");
    button.addEventListener("click", (e) => {
      // Not a click on the group header, which would collapse the group.
      e.stopPropagation();
      if (this.collapsible && group.collapsed) this.setCollapsed(group, false);
      this.draft = { group: group.path };
      this.focusDraft = true;
      void this.render();
    });
  }

  /** Opens or collapses a group, and remembers it across restarts. */
  private setCollapsed(group: TodoGroup, collapsed: boolean) {
    group.collapsed = collapsed ? true : undefined;
    // Only persisted: `saveSettings` would rebuild the store and redraw every panel.
    void this.run(() => this.plugin.saveData(this.plugin.settings));
  }

  /** Renders a section per group, in settings order; collapsible when there are several. */
  private renderGroups(list: HTMLElement, todos: Todo[]) {
    const byGroup = groupByPath(todos);
    for (const group of this.groups) {
      const groupTodos = byGroup.get(group.path) ?? [];
      const section = list.createDiv({ cls: "todo-panel-group" });
      // A collapsed state saved while there were several groups does not apply to a single one.
      section.toggleClass("is-collapsed", this.collapsible && group.collapsed === true);

      const header = section.createDiv({ cls: "todo-panel-group-header" });
      header.toggleClass("is-fixed", !this.collapsible);
      if (this.collapsible) header.createSpan({ cls: "todo-panel-group-arrow", text: "▾" });
      header.createSpan({ cls: "todo-panel-group-name", text: groupName(group) });
      header.createSpan({ cls: "todo-panel-group-count", text: String(groupTodos.length) });
      this.renderAddButton(header, group);
      if (this.collapsible) this.enableGroupHeader(header, section, group, todos);

      const body = section.createDiv({ cls: "todo-panel-group-body" });
      this.renderRows(body, groupTodos, todos, group.path);
    }
  }

  /** Clicking the header collapses or expands the group; dropping a dragged todo on it moves the todo there. */
  private enableGroupHeader(header: HTMLElement, section: HTMLElement, group: TodoGroup, todos: Todo[]) {
    {
      header.addEventListener("click", () => {
        this.setCollapsed(group, !group.collapsed);
        section.toggleClass("is-collapsed", group.collapsed === true);
      });
      header.addEventListener("dragover", (e) => {
        if (!this.contentEl.find(".is-dragging")) return;
        e.preventDefault();
        header.addClass("drop-target");
      });
      header.addEventListener("dragleave", () => header.removeClass("drop-target"));
      header.addEventListener("drop", (e) => {
        e.preventDefault();
        header.removeClass("drop-target");
        const dragged = todos.find((t) => t.id === e.dataTransfer?.getData("text/plain"));
        if (dragged) void this.run(() => this.plugin.store.move(dragged, group.path, null));
      });
    }
  }

  /** The row of a new todo being typed (see `Draft`). Esc, an empty text or × drop it without writing anything. */
  private renderDraft(parent: HTMLElement, draft: Draft) {
    const row = parent.createDiv({ cls: "todo-panel-item is-draft" });
    row.createDiv({ cls: "todo-panel-handle", text: "⋮⋮" });
    row.createEl("input", { attr: { type: "checkbox", disabled: "" } });
    const text = row.createSpan({
      cls: "todo-panel-text",
      attr: { contenteditable: "plaintext-only", spellcheck: "false", "data-placeholder": this.tagsOn ? `New todo… (${TAG_MARKER}tag)` : "New todo…" },
    });
    text.textContent = draft.text ?? "";

    // The field is handled once: when it loses the focus or is discarded, whichever comes first.
    let finished = false;
    const finish = (save: boolean, openNext: boolean) => {
      if (finished) return;
      finished = true;
      const typed = text.textContent ?? "";
      const { title, tags } = this.parse(typed);
      this.draft = undefined;
      if (!save || !title) {
        // While the mouse button is down the rows below must not move, or the click is lost: keep the
        // row's space and let the redraw after the release remove it.
        if (this.pointer.isDown) row.addClass("is-discarded");
        else row.remove();
        void this.render();
        return;
      }
      // Stays visible, no longer editable, until the saved todo is drawn in its place.
      text.contentEditable = "false";
      row.addClass("is-saving");
      void this.run(async () => {
        try {
          const created = await this.plugin.store.add(title, tags, draft.group, draft.after);
          // Enter also opens the next draft, below the todo just saved.
          if (openNext) {
            this.draft = { group: draft.group, after: created };
            this.focusDraft = true;
          }
        } catch (err) {
          // Don't lose what was typed: the draft comes back with it.
          this.draft = { ...draft, text: typed };
          throw err;
        }
        await this.render();
      });
    };

    let insertNext = false;
    let discarded = false;
    endEditOnKeys(text, () => (insertNext = true), () => (discarded = true));
    // Saved on Enter and when the field loses the focus, unless discarded. Switching to another
    // application also blurs the field; that is not leaving it, so the draft stays open.
    text.addEventListener("blur", () => {
      if (text.doc.hasFocus()) finish(!discarded, insertNext);
    });

    const del = createDeleteButton(row, "Discard new todo");
    // Keep the focus in the field until the click, then drop the draft without saving.
    del.addEventListener("mousedown", (e) => e.preventDefault());
    del.addEventListener("click", () => {
      discarded = true;
      finish(false, false);
    });
  }

  private renderTodo(parent: HTMLElement, todo: Todo, todos: Todo[]) {
    const row = parent.createDiv({ cls: "todo-panel-item" });
    row.toggleClass("is-done", todo.done);
    row.dataset.id = todo.id;

    const handle = row.createDiv({
      cls: "todo-panel-handle",
      text: "⋮⋮",
      attr: { draggable: "true", "aria-label": "Drag to reorder" },
    });
    this.enableDragging(row, handle, todo, todos);

    const check = row.createEl("input", { attr: { type: "checkbox" } });
    check.checked = todo.done;
    check.addEventListener("change", () => {
      const done = check.checked;
      void this.run(() => this.onCurrent(todo, (current) => this.plugin.store.setDone(current, done)));
    });

    const text = this.renderTodoText(row, todo);

    if (this.tagsOn && todo.tags.length) {
      const tagList = row.createDiv({ cls: "todo-panel-tags" });
      for (const tag of todo.tags) {
        const pill = tagList.createSpan({ cls: "todo-panel-tag", text: tag });
        this.styleTag(pill, tag);
      }
    }

    this.renderDeleteButton(row, text, todo);
  }

  /** Drag the handle to reorder, or onto a row of another group (or its header) to move. */
  private enableDragging(row: HTMLElement, handle: HTMLElement, todo: Todo, todos: Todo[]) {
    const clearMarks = () => row.removeClasses(["drop-before", "drop-after"]);
    handle.addEventListener("dragstart", (e) => {
      e.dataTransfer?.setData("text/plain", todo.id);
      e.dataTransfer?.setDragImage(row, 0, 0);
      row.addClass("is-dragging");
    });
    handle.addEventListener("dragend", () => {
      row.removeClass("is-dragging");
      this.contentEl.findAll(".drop-before, .drop-after").forEach((el) => el.removeClasses(["drop-before", "drop-after"]));
      this.contentEl.findAll(".drop-target").forEach((el) => el.removeClass("drop-target"));
    });
    row.addEventListener("dragover", (e) => {
      if (!this.contentEl.find(".is-dragging")) return;
      e.preventDefault();
      const rect = row.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      row.toggleClass("drop-before", before);
      row.toggleClass("drop-after", !before);
    });
    row.addEventListener("dragleave", clearMarks);
    row.addEventListener("drop", (e) => {
      e.preventDefault();
      const draggedId = e.dataTransfer?.getData("text/plain");
      const after = row.hasClass("drop-after");
      clearMarks();
      const dragged = draggedId && draggedId !== todo.id ? todos.find((t) => t.id === draggedId) : undefined;
      if (dragged) this.drop(dragged, todo, after, todos);
    });
  }

  /** Drops `dragged` above or below `target`: next to it in another group, else in a new order. */
  private drop(dragged: Todo, target: Todo, after: boolean, todos: Todo[]) {
    if (dragged.group !== target.group) {
      const siblings = todos.filter((t) => t.group === target.group);
      const before = after ? siblings[siblings.indexOf(target) + 1] ?? null : target;
      void this.run(() => this.plugin.store.move(dragged, target.group, before));
      return;
    }
    const order = todos.filter((t) => t !== dragged);
    order.splice(order.indexOf(target) + (after ? 1 : 0), 0, dragged);
    void this.run(() => this.plugin.store.reorder(order));
  }

  /** The editable title: saved when the field loses the focus (Enter also continues with a new todo below). */
  private renderTodoText(row: HTMLElement, todo: Todo) {
    const text = row.createSpan({
      cls: "todo-panel-text",
      text: todo.title,
      attr: { contenteditable: "plaintext-only", spellcheck: "false" },
    });
    // While editing, tags show as `@tag` text after the title.
    text.addEventListener("focus", () => {
      // A new todo that was started but not drawn (a redraw was skipped) must not appear and take the focus later.
      this.draft = undefined;
      this.focusDraft = false;
      if (!this.tagsOn) return;
      text.textContent = joinTags(todo.title, this.visibleTags(todo));
      placeCaretAtEnd(text);
    });

    let cancelled = false;
    let insertNext = false;
    endEditOnKeys(text, () => (insertNext = true), () => (cancelled = true));
    text.addEventListener("blur", () => {
      // The delete button has taken over this todo.
      const continueEditing = insertNext;
      insertNext = false;
      const wasCancelled = cancelled;
      cancelled = false;
      // The delete button has taken over this todo. The key flags are reset first: they would
      // outlive a removal that fails.
      if (row.hasClass("is-removing")) return;
      // Without a save the row must show the saved text again; the redraw that does it is skipped while
      // another todo has the focus.
      const restore = () => {
        text.textContent = todo.title;
        this.renderSoon();
      };
      const { title, tags } = this.parse(text.textContent ?? "");
      // Cancelled, or emptied: the old text comes back.
      if (wasCancelled || !title) {
        restore();
        return;
      }
      const tagsChanged = this.tagsOn && !sameTags(tags, this.visibleTags(todo));
      if (title === todo.title && !tagsChanged) {
        if (continueEditing) this.startDraft(todo);
        else restore();
        return;
      }
      void this.run(() =>
        this.onCurrent(todo, async (current) => {
          const raw = await this.plugin.store.update(current, {
            title: title !== todo.title ? title : undefined,
            tags: tagsChanged ? tags : undefined,
          });
          // The new todo goes below the saved line.
          if (continueEditing) this.startDraft({ ...current, raw });
        })
      );
    });
    return text;
  }

  private renderDeleteButton(row: HTMLElement, text: HTMLElement, todo: Todo) {
    const del = createDeleteButton(row, "Delete todo");
    // On the todo being edited, keep the focus until the click: a blur on mousedown would save it first.
    del.addEventListener("mousedown", (e) => {
      if (text.doc.activeElement === text) e.preventDefault();
    });
    del.addEventListener("click", () => {
      row.addClass("is-removing");
      // End an edit in progress first (it saves, or a new todo is written), so this removal comes after its write.
      this.contentEl.querySelector<HTMLElement>(FOCUSED_TEXT)?.blur();
      void this.run(async () => {
        try {
          await this.onCurrent(todo, (current) => this.plugin.store.remove(current));
        } catch (err) {
          row.removeClass("is-removing"); // the todo is still there: its edits must keep working
          throw err;
        }
      });
    });
  }
}
