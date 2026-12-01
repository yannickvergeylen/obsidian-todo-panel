import { AbstractInputSuggest, App, TFile } from "obsidian";

const MAX_SUGGESTIONS = 20;

/** Suggests the vault's markdown files for a text input. */
export class FileSuggest extends AbstractInputSuggest<TFile> {
  constructor(app: App, inputEl: HTMLInputElement, private onPick: (file: TFile) => void) {
    super(app, inputEl);
  }

  getSuggestions(query: string) {
    const q = query.toLowerCase();
    const found: TFile[] = [];
    // Stops at the limit instead of testing every file of a large vault on each keystroke.
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!file.path.toLowerCase().includes(q)) continue;
      found.push(file);
      if (found.length === MAX_SUGGESTIONS) break;
    }
    return found;
  }

  renderSuggestion(file: TFile, el: HTMLElement) {
    el.setText(file.path);
  }

  selectSuggestion(file: TFile) {
    this.onPick(file);
    this.close();
  }
}
