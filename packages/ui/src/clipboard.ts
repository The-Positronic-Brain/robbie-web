/** A setup code on the clipboard: how it gets there, how it is taken off, and saying when not. */

/** `navigator.clipboard` is missing over plain HTTP on a home network. */
export async function copy(text: string, source: HTMLElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!source) return false;
    const range = document.createRange();
    range.selectNodeContents(source);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return document.execCommand('copy');
  }
}

let leftBehind = false;
const listeners = new Set<() => void>();

/** Kept outside the screens: the one that copied the code may be gone by the time it matters. */
export const codeWarning = {
  get: (): boolean => leftBehind,
  set(value: boolean): void {
    leftBehind = value;
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/**
 * Take the code off the clipboard, only if it is still what is there. Where the clipboard cannot
 * be read, or written (plain HTTP, or reading is not allowed), a warning is raised instead.
 */
export async function forgetCopy(code: string): Promise<void> {
  try {
    if ((await navigator.clipboard.readText()) === code) {
      await navigator.clipboard.writeText('');
    }
  } catch {
    codeWarning.set(true);
  }
}
