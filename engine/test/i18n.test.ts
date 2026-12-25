import { describe, expect, it } from 'vitest';
import { ru } from '../dev/locales/ru';
import { en } from '../dev/locales/en';
import { es } from '../dev/locales/es';
import { tr } from '../dev/locales/tr';
import { HINTS_TR } from '../dev/hints.tr';
import { de } from '../dev/locales/de';
import { HINTS_DE } from '../dev/hints.de';
import { pt } from '../dev/locales/pt';
import { HINTS_PT } from '../dev/hints.pt';
import { ko } from '../dev/locales/ko';
import { HINTS_KO } from '../dev/hints.ko';
import { ja } from '../dev/locales/ja';
import { HINTS_JA } from '../dev/hints.ja';
import { fr } from '../dev/locales/fr';
import { HINTS_FR } from '../dev/hints.fr';
import { it as it_ } from '../dev/locales/it';
import { HINTS_IT } from '../dev/hints.it';
import { PRINT_STRINGS } from '../dev/locales/print';
import { TONE_STRINGS } from '../dev/locales/tone';
import { HINTS_EN } from '../dev/hints.en';
import { HINTS_ES } from '../dev/hints.es';
import { colorName, colorNameParts } from '../src/core/colorinfo';

// The HINTS aggregator imports the Svelte rune module, so the RU hints are read through it lazily.
const ruHints = async () => (await import('../dev/hints')).HINTS_RU as Record<string, [string, string]>;

const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const CYRILLIC = /[А-Яа-яЁё]/;

describe('interface dictionaries', () => {
  it('keeps every language, follows the device language and tags Portuguese as Brazilian', async () => {
    (globalThis as Record<string, unknown>).$state = <T>(v: T) => v;
    const { LANGS, langFrom, localeTag } = await import('../dev/i18n.svelte');
    expect(LANGS.map(([l]) => l)).toEqual(['ru', 'en', 'es', 'tr', 'de', 'pt', 'ko', 'ja', 'fr', 'it']);
    expect(['pt-BR', 'ko-KR', 'ja', 'fr-CA', 'it-IT', 'zh-CN'].map((l) => langFrom([l]))).toEqual(['pt', 'ko', 'ja', 'fr', 'it', 'en']);
    expect(localeTag('pt')).toBe('pt-BR');
  });

  for (const [name, d] of [['en', en], ['es', es], ['tr', tr], ['de', de], ['pt', pt], ['ko', ko], ['ja', ja], ['fr', fr], ['it', it_]] as const) {
    it(`${name}: same keys and placeholders as ru, no Russian left`, () => {
      expect(Object.keys(d).sort()).toEqual(Object.keys(ru).sort());
      for (const k of Object.keys(ru) as Array<keyof typeof ru>) {
        expect(holes(d[k]), `${name} ${k}`).toBe(holes(ru[k]));
        expect(d[k].trim().length, `${name} ${k} empty`).toBeGreaterThan(0);
        expect(CYRILLIC.test(d[k]), `${name} ${k}: ${d[k]}`).toBe(false);
      }
    });
  }

  it('hints: every RU hint exists in every other language, without Russian', async () => {
    const r = await ruHints();
    for (const [name, h] of [['en', HINTS_EN], ['es', HINTS_ES], ['tr', HINTS_TR], ['de', HINTS_DE], ['pt', HINTS_PT], ['ko', HINTS_KO], ['ja', HINTS_JA], ['fr', HINTS_FR], ['it', HINTS_IT]] as const) {
      expect(Object.keys(h).sort()).toEqual(Object.keys(r).sort());
      for (const [k, [title, text]] of Object.entries(h)) {
        expect(title && text, `${name} ${k}`).toBeTruthy();
        expect(CYRILLIC.test(title + text), `${name} ${k}`).toBe(false);
      }
    }
  });

  it('later languages are translations, not English under another name; print and tone texts are complete', () => {
    for (const d of [tr, de, pt, ko, ja, fr, it_]) {
      const same = (Object.keys(en) as Array<keyof typeof en>).filter((k) => d[k] === en[k] && /[a-z]{4,} [a-z]{4,}/i.test(en[k]));
      expect(same).toEqual([]);
    }
    for (const table of [PRINT_STRINGS, TONE_STRINGS]) {
      for (const d of [table.tr, table.de, table.pt, table.ko, table.ja, table.fr, table.it]) {
        expect(Object.keys(d).sort()).toEqual(Object.keys(table.ru).sort());
        for (const [k, v] of Object.entries(d)) expect(holes(v), k).toBe(holes((table.ru as Record<string, string>)[k]));
      }
    }
  });

  it('the iOS shell lists and translates every interface language', async () => {
    const { readFileSync } = await import('node:fs');
    const app = new URL('../ios/App/App/', import.meta.url);
    const plist = readFileSync(new URL('Info.plist', app), 'utf8');
    const project = readFileSync(new URL('../App.xcodeproj/project.pbxproj', app), 'utf8');
    const listed = plist.split('<key>CFBundleLocalizations</key>')[1].split('</array>')[0];
    const keys = (s: string) => [...s.matchAll(/^"(\w+)" = ".+";$/gm)].map((m) => m[1]).sort();
    for (const lang of ['en', 'ru', 'es', 'tr', 'de', 'pt-BR', 'ko', 'ja', 'fr', 'it']) {
      expect(listed).toContain(`<string>${lang}</string>`);
      expect(project).toMatch(new RegExp(`path = "?${lang}\\.lproj/InfoPlist\\.strings"?;`));
      expect(keys(readFileSync(new URL(`${lang}.lproj/InfoPlist.strings`, app), 'utf8'))).toEqual(['NSCameraUsageDescription', 'NSPhotoLibraryAddUsageDescription']);
    }
  });

  it('colour names: language-neutral parts give the same Russian name as before', () => {
    expect(colorName([230, 40, 40])).toBe('красный');
    expect(colorNameParts([230, 40, 40])).toEqual({ base: 'red', tone: '', muted: false });
    expect(colorNameParts([90, 50, 20]).base).toBe('brown');
    expect(colorNameParts([20, 20, 22]).base).toBe('black');
    expect(colorNameParts([60, 60, 60])).toEqual({ base: 'grey', tone: 'dark', muted: false });
    for (const rgb of [[10, 120, 200], [180, 200, 80], [240, 240, 250], [120, 90, 160]] as Array<[number, number, number]>) {
      const p = colorNameParts(rgb);
      expect(`hue.${p.base}` in ru).toBe(true);
    }
  });
});
