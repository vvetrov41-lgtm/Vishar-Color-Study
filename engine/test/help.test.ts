import { describe, expect, it } from 'vitest';

// The dictionaries sit on a Svelte rune module; here the rune is a plain value.
(globalThis as Record<string, unknown>).$state = <T>(v: T) => v;
const { HELP, HELP_LABELS, fillPlaceholders, helpContent, HELP_SECTIONS } = await import('../dev/locales/help');
const { i18n } = await import('../dev/i18n.svelte');

const CYRILLIC = /[А-Яа-яЁё]/;

describe('help', () => {
  it('names only controls that exist, in every language', () => {
    for (const items of Object.values(HELP)) for (const item of items) for (const [lang, e] of Object.entries(item)) {
      for (const [, name] of [e.title, ...e.paras].join(' ').matchAll(/\{(\w+)\}/g)) {
        expect(HELP_LABELS[name], `${lang}: {${name}}`).toBeTypeOf('function');
      }
    }
  });

  it('resolves every placeholder, without Russian outside Russian', () => {
    const was = i18n.lang;
    for (const lang of ['ru', 'en', 'es', 'tr', 'de', 'pt', 'ko', 'ja', 'fr', 'it'] as const) {
      i18n.lang = lang;
      for (const s of HELP_SECTIONS) for (const item of helpContent(s)) {
        const text = [item.title, ...item.paras].join(' ');
        expect(text, `${lang} ${s}`).not.toMatch(/\{\w+\}/);
        if (lang !== 'ru') expect(CYRILLIC.test(text), `${lang} ${s}: ${text}`).toBe(false);
      }
    }
    i18n.lang = was;
    expect(fillPlaceholders('{nosuch}')).toBe('{nosuch}');
  });
});
