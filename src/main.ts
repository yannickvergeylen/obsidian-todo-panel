import { Plugin, normalizePath } from "obsidian";
import { MarkdownStore } from "./MarkdownStore";
import { TodoSettingTab } from "./TodoSettingTab";
import { TodoView } from "./TodoView";
import { ExistingFileModal } from "./ExistingFileModal";
import { DEFAULT_GROUP_PATH, defaultGroupPath } from "./groups";
import { readSettings } from "./settings";
import { VIEW_TYPE } from "./types";
import type { TodoSettings, TodoStore } from "./types";

export default class TodoPanelPlugin extends Plugin {
  settings!: TodoSettings;
  store!: TodoStore;

  async onload() {
    await this.loadSettings();
    this.updateStore();

    this.registerView(VIEW_TYPE, (leaf) => new TodoView(leaf, this));
    this.addRibbonIcon("check-square", "Open todo panel", () => {
      void this.activateView();
    });
    this.addCommand({
      id: "open",
      name: "Open panel",
      callback: () => {
        void this.activateView();
      },
    });
    this.addSettingTab(new TodoSettingTab(this.app, this));

    // Keep groups pointing at their files when a file, or a folder holding them, is renamed or moved.
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        let changed = false;
        for (const group of this.settings.groups) {
          const path = normalizePath(group.path);
          if (path === oldPath || path.startsWith(`${oldPath}/`)) {
            group.path = file.path + path.slice(oldPath.length);
            changed = true;
          }
        }
        if (changed) void this.saveSettings();
      })
    );
  }

  private async loadSettings() {
    const { settings, changed, addedDefault } = readSettings(await this.loadData(), () => defaultGroupPath(this.app));
    this.settings = settings;
    // Persist upgrades and the default group, so its name stays put once its file exists.
    if (changed) await this.saveData(settings);
    if (addedDefault) this.app.workspace.onLayoutReady(() => this.offerExistingFile(settings.groups[0].path));
  }

  /** On first run, when `todo.md` exists and the default group had to take another name: offers to use that note instead. */
  private offerExistingFile(newPath: string) {
    const existing = this.app.vault.getFiles().find((f) => f.path.toLowerCase() === DEFAULT_GROUP_PATH);
    if (!existing || existing.path.toLowerCase() === newPath.toLowerCase()) return;
    new ExistingFileModal(this.app, existing.path, newPath, () => {
      const group = this.settings.groups.find((g) => g.path === newPath);
      if (!group) return;
      group.path = existing.path;
      void this.saveSettings();
    }).open();
  }

  /** Opens Obsidian's settings on this plugin's tab (`app.setting` is not in the public typings). */
  openSettings() {
    const { setting } = this.app as unknown as { setting: { open(): void; openTabById(id: string): void } };
    setting.open();
    setting.openTabById(this.manifest.id);
  }

  async activateView() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getRightLeaf(false)!;
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await workspace.revealLeaf(leaf);
  }

  /** Rebuilds the store from the current settings and redraws open panels. */
  updateStore() {
    const { groups, tags } = this.settings;
    this.store = new MarkdownStore(
      this.app,
      groups.map((g) => normalizePath(g.path)),
      tags
    );
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      // Background tabs may hold a lazy-loaded placeholder instead of the view.
      if (leaf.view instanceof TodoView) void leaf.view.render();
    }
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.updateStore();
  }
}
