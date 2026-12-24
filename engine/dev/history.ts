// Undo and redo (B6): a bounded stack of states. A state is compared by its key, so a change
// that ends where it began adds nothing. Images are held by reference, never copied.
export const HISTORY_LIMIT = 50;

export class History<T> {
  private items: Array<{ key: string; value: T }> = [];
  private at = -1;
  constructor(private limit = HISTORY_LIMIT) {}

  clear() { this.items = []; this.at = -1; }

  /** Records a state; drops what could be redone. */
  push(key: string, value: T) {
    if (this.items[this.at]?.key === key) return;
    this.items = [...this.items.slice(0, this.at + 1), { key, value }].slice(-(this.limit + 1));
    this.at = this.items.length - 1;
  }

  get canUndo() { return this.at > 0; }
  get canRedo() { return this.at < this.items.length - 1; }
  undo(): T | null { return this.canUndo ? this.items[--this.at].value : null; }
  redo(): T | null { return this.canRedo ? this.items[++this.at].value : null; }
}
