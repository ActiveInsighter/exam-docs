import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

it('merges Android hashes in route order and rejects incomplete or inconsistent shards', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'docs-versions-'));
  const command = resolve('scripts/merge-doc-versions.mjs');
  const run = (...files: string[]) => execFileSync(process.execPath, [command, ...files], {
    cwd, env: { ...process.env, STATIC_DOCS_SHARD_COUNT: '2' }, stdio: 'pipe',
  });
  try {
    mkdirSync(join(cwd, '.static-docs'));
    writeFileSync(join(cwd, '.static-docs/doc-sources.json'), '{}');
    const directory = createHash('sha256').update('{}').digest('hex');
    const header = { version: 1, directory, androidMarkdownVersion: 2 };
    const part = (name: string, route: string, digest = directory) =>
      writeFileSync(join(cwd, name), JSON.stringify({ ...header, directory: digest, pages: { [route]: name } }));
    part('a', '/docs/数学');
    part('b', '/docs/408');
    run('a', 'b');
    const json = readFileSync(join(cwd, '.static-docs/doc-versions.json'), 'utf8');
    expect(Object.keys(JSON.parse(json).pages)).toEqual(['/docs/408', '/docs/数学']);
    expect(() => run('a')).toThrow(/Missing Android/);
    expect(() => run('a', 'a')).toThrow(/Duplicate Android/);
    part('b', '/docs/408', 'stale');
    expect(() => run('a', 'b')).toThrow(/Inconsistent directory/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
