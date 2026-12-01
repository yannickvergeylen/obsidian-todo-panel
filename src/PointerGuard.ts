/**
 * Tracks whether the primary mouse button is down in a panel. While it is, the panel must not be redrawn:
 * a button replaced under the cursor loses its click. A redraw skipped meanwhile is run after the release.
 */
export class PointerGuard {
  private down = false;
  private destroyed = false;
  private pending = false;
  /** Listens for the whole life of the guard. */
  private readonly lifetime = new AbortController();
  /** Listens for the release of the current press only. */
  private pressAbort?: AbortController;
  private timer?: number;

  constructor(private el: HTMLElement, private redraw: () => void) {
    el.addEventListener("mousedown", (e) => this.press(e), { signal: this.lifetime.signal });
  }

  get isDown() {
    return this.down;
  }

  /** Asks for a redraw to run once the button is released. */
  defer() {
    this.pending = true;
    this.armTimer();
  }

  destroy() {
    this.destroyed = true;
    this.lifetime.abort();
    this.pressAbort?.abort();
    this.clearTimer();
  }

  private press(e: MouseEvent) {
    // Only the primary button: another one may open a menu that swallows the mouseup.
    if (e.button !== 0) return;
    this.down = true;
    // The release can happen anywhere in the window the panel is in right now (it may be a pop-out
    // window), so listen there for as long as this press lasts.
    this.pressAbort?.abort();
    const abort = new AbortController();
    this.pressAbort = abort;
    const win = this.el.win;
    const release = () => {
      abort.abort();
      this.release();
    };
    const options = { capture: true, signal: abort.signal };
    for (const type of ["mouseup", "dragend", "contextmenu", "pointercancel"] as const) {
      win.document.addEventListener(type, release, options);
    }
    win.addEventListener("blur", release, options);
  }

  private release() {
    this.clearTimer();
    if (!this.down) return;
    this.down = false;
    // After the click that follows the mouseup has been delivered.
    activeWindow.setTimeout(() => this.flush(), 0);
  }

  /** Safety net: a release that never arrives must not hold back redraws for good (a drag may take long). */
  private armTimer() {
    if (this.timer !== undefined) return;
    this.timer = activeWindow.setTimeout(() => {
      this.timer = undefined;
      if (this.el.querySelector(".is-dragging")) {
        this.armTimer();
        return;
      }
      this.down = false;
      this.flush();
    }, 3000);
  }

  private clearTimer() {
    if (this.timer === undefined) return;
    activeWindow.clearTimeout(this.timer);
    this.timer = undefined;
  }

  private flush() {
    if (!this.pending || this.destroyed) return;
    this.pending = false;
    this.redraw();
  }
}
