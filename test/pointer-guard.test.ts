import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PointerGuard } from "../src/PointerGuard";

/** A panel element in a window, as far as the guard looks at them; events are real DOM-style events. */
function setup(dragging = () => false) {
  const doc = new EventTarget();
  const win = Object.assign(new EventTarget(), { document: doc });
  const el = Object.assign(new EventTarget(), {
    win,
    querySelector: (selector: string) => (selector === ".is-dragging" && dragging() ? {} : null),
  });
  const redraw = vi.fn();
  const guard = new PointerGuard(el as unknown as HTMLElement, redraw);
  const press = (button = 0) => el.dispatchEvent(Object.assign(new Event("mousedown"), { button }));
  const release = (type = "mouseup") => doc.dispatchEvent(new Event(type));
  return { guard, redraw, press, release, win };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("activeWindow", globalThis);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("PointerGuard", () => {
  it("is down from the press of the primary button until the release", () => {
    const { guard, press, release } = setup();
    expect(guard.isDown).toBe(false);
    press();
    expect(guard.isDown).toBe(true);
    release();
    expect(guard.isDown).toBe(false);
  });
  it("ignores other buttons", () => {
    const { guard, press } = setup();
    press(2);
    expect(guard.isDown).toBe(false);
  });
  it.each(["mouseup", "dragend", "contextmenu", "pointercancel"])("a %s on the document ends the press", (type) => {
    const { guard, press, release } = setup();
    press();
    release(type);
    expect(guard.isDown).toBe(false);
  });
  it("the window losing the focus ends the press", () => {
    const { guard, press, win } = setup();
    press();
    win.dispatchEvent(new Event("blur"));
    expect(guard.isDown).toBe(false);
  });
  it("runs a deferred redraw after the release, once the click has been delivered", () => {
    const { guard, redraw, press, release } = setup();
    press();
    guard.defer();
    release();
    expect(redraw).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(redraw).toHaveBeenCalledTimes(1);
  });
  it("does not redraw after a release when none was deferred", () => {
    const { press, release, redraw } = setup();
    press();
    release();
    vi.advanceTimersByTime(10_000);
    expect(redraw).not.toHaveBeenCalled();
  });
  it("redraws once for several deferrals", () => {
    const { guard, redraw, press, release } = setup();
    press();
    guard.defer();
    guard.defer();
    release();
    vi.advanceTimersByTime(0);
    expect(redraw).toHaveBeenCalledTimes(1);
  });
  it("a deferral with no press open waits for the safety delay", () => {
    const { guard, redraw } = setup();
    guard.defer();
    vi.advanceTimersByTime(2999);
    expect(redraw).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(redraw).toHaveBeenCalledTimes(1);
  });
  it("lets a lost release go after 3 s", () => {
    const { guard, redraw, press } = setup();
    press();
    guard.defer();
    vi.advanceTimersByTime(2999);
    expect(guard.isDown).toBe(true);
    vi.advanceTimersByTime(1);
    expect(guard.isDown).toBe(false);
    expect(redraw).toHaveBeenCalledTimes(1);
  });
  it("keeps waiting while a todo is being dragged", () => {
    let dragging = true;
    const { guard, redraw, press } = setup(() => dragging);
    press();
    guard.defer();
    vi.advanceTimersByTime(9000);
    expect(guard.isDown).toBe(true);
    expect(redraw).not.toHaveBeenCalled();
    dragging = false;
    vi.advanceTimersByTime(3000);
    expect(redraw).toHaveBeenCalledTimes(1);
  });
  it("does nothing after destroy", () => {
    const { guard, redraw, press, release } = setup();
    press();
    guard.defer();
    guard.destroy();
    release();
    vi.advanceTimersByTime(10_000);
    expect(redraw).not.toHaveBeenCalled();
  });
});
