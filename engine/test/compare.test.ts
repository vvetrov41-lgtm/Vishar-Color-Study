import { describe, expect, it } from 'vitest';
import { compareVerdict, DEFAULT_COMPARE, valueOf10 } from '../src/core/colorinfo';

describe('A/B verdict', () => {
  it('identical colours are «same» with no differences', () => {
    const v = compareVerdict([120, 80, 60], [120, 80, 60]);
    expect(v.dE).toBe('same');
    expect([v.value.step, v.warmth.step, v.chroma.step]).toEqual([0, 0, 0]);
    expect(v.opposite).toBe(false);
  });
  it('grey steps: strong lightness contrast, no warmth or chroma change', () => {
    const v = compareVerdict([60, 60, 60], [200, 200, 200]);
    expect(v.dE).toBe('different');
    expect(v.value).toEqual({ step: 2, dir: 1 });
    expect(v.warmth.step).toBe(0);
    expect(v.chroma.step).toBe(0);
    expect(compareVerdict([200, 200, 200], [60, 60, 60]).value.dir).toBe(-1);
  });
  it('orange vs blue: opposite, B cooler', () => {
    const v = compareVerdict([230, 120, 40], [40, 110, 220]);
    expect(v.opposite).toBe(true);
    expect(v.warmth).toEqual({ step: 2, dir: -1 });
  });
  it('a muted version of the same red: B less saturated, not opposite', () => {
    const v = compareVerdict([200, 40, 40], [150, 95, 90]);
    expect(v.chroma.dir).toBe(-1);
    expect(v.chroma.step).toBe(2);
    expect(v.opposite).toBe(false);
  });
  it('a barely different pair is close', () => {
    expect(compareVerdict([120, 120, 120], [122, 121, 120]).dE).toMatch(/same|close/);
  });
  it('thresholds are tunable', () => {
    const v = compareVerdict([120, 120, 120], [128, 128, 128], { ...DEFAULT_COMPARE, value: [10, 20] });
    expect(v.value.step).toBe(0);
  });
  it('value of 10 follows L*', () => {
    expect(valueOf10(0)).toBe(0);
    expect(valueOf10(54)).toBe(5);
    expect(valueOf10(100)).toBe(10);
  });
});
