import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderAndroidMarkdown, renderStaticMarkdown } from '../lib/markdown-export.mjs';

const scope = 'content/docs/408';
function cards(body: string) {
  return [...body.matchAll(/<Question\b([^>]+)>([\s\S]*?)<\/Question>/gu)]
    .filter(([, attrs]) => /\btype="single"/u.test(attrs))
    .map(([, attrs, content]) => ({
      id: /\bid="([^"]+)"/u.exec(attrs)?.[1],
      options: [...content.matchAll(/<Option\b([^>]*)>([\s\S]*?)<\/Option>/gu)]
        .map(([, props, value]) => ({ value: value.trim(), correct: /\bcorrect\b/u.test(props) })),
      content,
    }));
}

function readDir(path: string): string[] {
  return readdirSync(path, { withFileTypes: true }).flatMap(entry => {
    const full = join(path, entry.name);
    return entry.isDirectory() ? readDir(full) : entry.name.endsWith('.mdx') ? [full] : [];
  });
}

describe('408 past-exam choice alternatives', () => {
  const annual = readDir(join(scope, '408历年真题')).flatMap(path => cards(readFileSync(path, 'utf8')));
  const classified = readDir(join(scope, 'past-exams')).flatMap(path => cards(readFileSync(path, 'utf8')));
  const all = [...annual, ...classified];

  it('retains four distinguishable, nonempty options and one key in both editions', () => {
    // The classified collection covers 2009–2025. The 2026 paper is annual-only.
    expect(classified).toHaveLength(17 * 40);
    expect(annual.filter(q => !q.id?.startsWith('408-2026-'))).toHaveLength(classified.length);
    expect(annual.filter(q => q.id?.startsWith('408-2026-'))).toHaveLength(40);
    for (const { id, options } of all) {
      expect(options, id).toHaveLength(4);
      expect(options.filter(option => option.correct), id).toHaveLength(1);
      const texts = options.map(option => option.value.normalize('NFKC').replace(/\s+/gu, ''));
      expect(texts.includes(''), id).toBe(false);
      expect(new Set(texts).size, id).toBe(4);
      for (const [path] of options.flatMap(o => [...o.value.matchAll(/!\[[^\]]*\]\((\/img\/[^)]+)\)/gu)]).map(m => [m[1]])) {
        expect(existsSync('public' + path), id + ' ' + path).toBe(true);
      }
    }
  });

  it('keeps the complete 2026 paper and all its vector diagrams', () => {
    const body = readFileSync(join(scope, '408历年真题/2026.mdx'), 'utf8');
    expect([...body.matchAll(/<Question id="408-2026-(\d+)"/gu)].map(m => Number(m[1])))
      .toEqual(Array.from({ length: 47 }, (_, i) => i + 1));
    const paths = [...body.matchAll(/!\[[^\]]+\]\(([^)]+)\)/gu)].map(m => m[1]);
    expect(new Set(paths).size).toBe(32);
    const solutions = [...body.matchAll(/<Solution>([\s\S]*?)<\/Solution>/gu)].map(m => m[1]);
    expect(solutions).toHaveLength(47);
    for (const solution of solutions) expect(solution).toMatch(/【(?:点评|提示)】/u);
    expect(solutions.join('').match(/\/img\/408-2026\/a[\w-]+\.svg/gu)).toHaveLength(22);
    for (const { id, options, content } of cards(body)) {
      const key = 'ABCD'[options.findIndex(option => option.correct)];
      expect(content, id).toContain('**答案 ' + key + '**');
    }
    expect(body).toContain('## 三、试卷分析');
    for (const path of paths) {
      expect(path).toMatch(/^\/img\/408-2026\/[\w-]+\.svg$/u);
      const svg = readFileSync(join('public', path), 'utf8');
      expect(svg).toMatch(/<svg\b[^>]*viewBox=/u);
      expect(svg).not.toMatch(/<image\b|data:image/iu);
    }
  });

  it('keeps the repeated port name as a genuine distinct distractor', () => {
    for (const id of ['408-2017-21', '408-7c4a2e-021']) {
      const q = all.find(q => q.id === id);
      expect(q?.options[2].value.replace(/\s+/gu, '')).toBe('I/O端口和I/O端口之间');
      expect(q?.options[3].correct).toBe(true);
    }
  });

  it.each([
    ['408-2009-04', '408-ada0b4-012', /2009-q04-/u],
    ['408-2010-03', '408-67f846-019', /2010-q03-option-/u],
    ['408-2017-08', '408-ada0b4-004', /2017-q08-/u],
  ] as const)('exports separately selectable original tree figures for %s', async (a, c, prefix) => {
    for (const id of [a, c]) {
      const card = all.find(q => q.id === id)!;
      expect(card.options).toHaveLength(4);
      const source = '<Question id="' + id + '" type="single">' + card.content + '</Question>';
      const android = renderAndroidMarkdown(source, {title: '408', sourcePath:'408/test.mdx'});
      const normal = await renderStaticMarkdown(source, {title: '408', url: '/docs/408/test'});
      const shared = card.options.map(option => {
        const path = /\]\((\/img\/[^)]+)\)/u.exec(option.value)?.[1];
        expect(path, id).toMatch(prefix);
        expect(android, id).toContain(path);
        expect(normal, id).toContain(path);
        return path;
      });
      expect(new Set(shared).size).toBe(4);
    }
  });
});
