import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { renderAndroidMarkdown, renderStaticMarkdown } from '../lib/markdown-export.mjs';

async function question(sourcePath: string, id: string) {
  const file = await readFile(`content/docs/${sourcePath}`, 'utf8');
  const start = file.indexOf(`<Question id="${id}"`);
  expect(start, id).toBeGreaterThanOrEqual(0);
  const source = file.slice(start, file.indexOf('</Question>', start) + '</Question>'.length);
  const title = '408';
  const android = renderAndroidMarkdown(source, { title, sourcePath });
  const plain = await renderStaticMarkdown(source, { title, url: '/docs/408' });
  return [source, android, plain];
}

describe('Code-heavy 408 questions in web source and both Markdown exports', () => {
  it('keeps the two thread programs in separate multiline fences', async () => {
    const outputs = await question('408/past-exams/03-操作系统/02-进程管理.mdx', '408-591a95-042');
    for (const output of outputs) {
      const programs = [...output.matchAll(/^```text\n(int x = 0;\n[\s\S]+?)\n```$/gm)].map(m => m[1]);
      expect(programs).toHaveLength(2);
      expect(programs[0]).toContain('Thread1()\n{ int a;\n  a = 1; x += 1;');
      expect(programs[0]).toContain('Thread2()\n{ int a;\n  a = 2; x += 2;');
      expect(programs[1]).toContain('Thread3()\n{ int a;\n  a = x; x += 3;');
      expect(programs[1]).toContain('Thread4()\n{ int b;\n  b = x; x += 4;');
    }
  });

  it('keeps the CPU control groups in ordered steps without joining inline code spans', async () => {
    for (const output of await question(
      '408/past-exams-large-questions/02-计算机组成原理/05-中央处理器（CPU）.mdx', '408-605176-012',
    )) {
      expect(output).toContain('1. `PCout=1`、`MARin=1`、`Tin=1`、`MEMop=read`');
      expect(output).toContain('2. `MUXop=①`、`ALUop=add`、`SRop=②`');
      expect(output).toContain('4. `⑧=1`、`R0in=1`');
    }
  });

  it.each([
    ['408/past-exams-large-questions/04-计算机网络/05-传输层.mdx', '408-ad3c14-023', 6],
    ['408/408历年真题/2012.mdx', '408-2012-47', 6],
    ['408/27分类模拟题/大题/计算机网络/05-传输层.mdx', 'sim1127-wd408-2027-s07-q47', 8],
    ['408/王道八套卷/大题/计算机网络/05-传输层.mdx', 'wd408-2027-s07-q47', 8],
  ] as const)('preserves short packet rows and their byte order in %s', async (path, id, count) => {
    const [source, ...exports] = await question(path, id);
    const packets = (text: string) => [...text.matchAll(/^```text\n(45 [\da-f\s]+?)\n```$/gm)]
      .map(match => match[1]);
    const expected = packets(source);
    expect(expected).toHaveLength(count);
    for (const packet of expected) {
      const bytes = packet.split(/\s+/);
      expect(bytes).toHaveLength(count === 6 ? 40 : parseInt(bytes.slice(2, 4).join(''), 16));
      for (const row of packet.split('\n')) expect(row).toMatch(/^[\da-f]{2}( [\da-f]{2}){0,9}$/);
    }
    for (const output of exports) expect(packets(output)).toEqual(expected);
  });
});
