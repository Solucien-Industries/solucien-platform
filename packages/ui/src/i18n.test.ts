import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function extractLocaleKeys(src: string, locale: 'en' | 'af' | 'fr'): Set<string> {
  const re = new RegExp(`\\n  ${locale}: \\{([\\s\\S]*?)\\n  \\},`);
  const match = src.match(re);
  if (!match) throw new Error(`Locale block not found: ${locale}`);
  const keys = new Set<string>();
  for (const m of match[1]!.matchAll(/^\s*'([^']+)':/gm)) {
    keys.add(m[1]!);
  }
  return keys;
}

describe('i18n dictionary parity', () => {
  it('defines matching keys across English, Afrikaans, and French', () => {
    const src = readFileSync(resolve(__dirname, 'i18n.tsx'), 'utf8').replace(/\r\n/g, '\n');
    const en = extractLocaleKeys(src, 'en');
    const af = extractLocaleKeys(src, 'af');
    const fr = extractLocaleKeys(src, 'fr');

    expect(en.size).toBeGreaterThan(200);
    expect([...en].filter((k) => !af.has(k))).toEqual([]);
    expect([...af].filter((k) => !en.has(k))).toEqual([]);
    expect([...en].filter((k) => !fr.has(k))).toEqual([]);
    expect([...fr].filter((k) => !en.has(k))).toEqual([]);
  });
});
