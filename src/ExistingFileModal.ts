import { App, Modal, Setting } from "obsidian";

/**
 * Asked once, on first run, when the vault already has a `todo.md`: use it as the first group, or
 * leave it alone and keep the new file the plugin picked. Closing the dialog keeps the new file.
 */
export class ExistingFileModal extends Modal {
  constructor(
    app: App,
    private existingPath: string,
    private newPath: string,
    private onUse: () => void
  ) {
    super(app);
  }

  onOpen() {
    const { contentEl } = this;
    this.setTitle(`Use ${this.existingPath} for your todos?`);
    contentEl.createEl("p", {
      text: `Your vault already has ${this.existingPath}. The panel can use it as your first todo list, or create ${this.newPath} and leave your note alone.`,
    });
    contentEl.createEl("p", {
      cls: "todo-panel-modal-warning",
      text:
        "Only lines like \"- [ ] task\" count as todos and everything else stays as it is, but the panel writes to this file: " +
        "new todos are added at the end, and todos you edit, reorder or delete change their lines. " +
        "If the note is not a checkbox list, the panel starts empty and your todos are added below your text.",
    });
    new Setting(contentEl)
      .addButton((b) =>
        b
          .setButtonText(`Use ${this.existingPath}`)
          .setCta()
          .onClick(() => {
            this.onUse();
            this.close();
          })
      )
      .addButton((b) => b.setButtonText(`Create ${this.newPath}`).onClick(() => this.close()));
  }

  onClose() {
    this.contentEl.empty();
  }
}
