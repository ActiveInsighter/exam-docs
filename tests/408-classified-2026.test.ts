import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const docs = join(process.cwd(), 'content/docs/408');
const questionBlocks = (s: string) => [...s.matchAll(/^<Question id="([^"]+)"[^\n]*\n[\s\S]*?^<\/Question>/gmu)];
const all = (start: number, length: number) => Array.from({ length }, (_, i) => start + i);
const subjectIndex = (n: number) => (
  n <= 11 || n === 41 || n === 42 ? 1
    : n <= 22 || n === 43 || n === 44 ? 2
      : n <= 32 || n === 45 || n === 46 ? 3 : 4
);

describe('2026 408 questions in the existing classified collections', () => {
  it('imports each question once with its annual number, stem, options, points, and full solution', () => {
    const annual = new Map(questionBlocks(readFileSync(join(docs, '408历年真题/2026.mdx'), 'utf8'))
      .map(([block, id]) => [id, block]));
    const totals = { single: 0, essay: 0 };
    const numbers: Record<keyof typeof totals, number[]> = { single: [], essay: [] };
    const locations = new Map<number, string>();
    for (const [dir, type, idPrefix] of [
      ['past-exams', 'single', 'pe'],
      ['past-exams-large-questions', 'essay', 'pel'],
    ] as const) {
      const root = join(docs, dir);
      for (const subject of readdirSync(root).filter((name) => /^0[1-4]-/u.test(name))) {
        for (const name of readdirSync(join(root, subject)).filter((f) => /^\d{2}-.+\.mdx$/u.test(f))) {
          const source = readFileSync(join(root, subject, name), 'utf8');
          for (const match of questionBlocks(source)) {
            totals[type]++;
            const [block, id] = match;
            if (!id.startsWith(`408-${idPrefix}-2026-`)) continue;
            const number = id.slice(-2);
            const n = Number(number);
            expect(Number(subject.slice(0, 2))).toBe(subjectIndex(n));
            expect(locations.has(n)).toBe(false);
            locations.set(n, subject.slice(0, 2) + '/' + name.slice(0, 2));
            numbers[type].push(n);
            expect(block).toContain(`type="${type}" number="2026·${number}"`);
            expect(block.replace(`408-${idPrefix}-2026-`, '408-2026-').replace(` number="2026·${number}"`, ''))
              .toBe(annual.get(`408-2026-${number}`));
            for (const [, asset] of block.matchAll(/\]\((\/img\/408-2026\/[^\s)]+)\)/gu)) {
              expect(existsSync(join(process.cwd(), 'public', asset))).toBe(true);
            }
          }
        }
      }
    }
    expect(totals).toEqual({ single: 720, essay: 126 });
    expect(numbers.single.sort((a, b) => a - b)).toEqual(all(1, 40));
    expect(numbers.essay.sort((a, b) => a - b)).toEqual(all(41, 7));
    for (const [n, target] of [
      [8, '01/06'], [16, '02/01'], [19, '02/03'], [22, '02/06'], [24, '03/01'], [36, '04/03'],
      [41, '01/06'], [42, '01/03'], [43, '02/04'], [44, '02/05'], [45, '03/02'], [46, '03/04'], [47, '04/05'],
    ] as const) expect(locations.get(n)).toBe(target);
  });
});
