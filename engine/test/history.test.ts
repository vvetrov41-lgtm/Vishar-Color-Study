import { describe, expect, it } from 'vitest';
import { History } from '../dev/history';

describe('History', () => {
  it('walks back and forward, ignores repeats, cuts the redo branch', () => {
    const h = new History<number>();
    h.push('1', 1); h.push('1', 1); h.push('2', 2); h.push('3', 3);
    expect(h.undo()).toBe(2);
    expect(h.undo()).toBe(1);
    expect(h.undo()).toBeNull();
    expect(h.redo()).toBe(2);
    h.push('4', 4);
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe(2);
  });
  it('keeps at least 20 and at most the limit of undo steps', () => {
    const h = new History<number>();
    for (let i = 0; i < 80; i++) h.push(String(i), i);
    let n = 0;
    while (h.undo() !== null) n++;
    expect(n).toBe(50);
  });
});
