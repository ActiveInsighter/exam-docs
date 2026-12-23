import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { androidMarkdownVersion } from '../lib/android-markdown-version.mjs';

const parts = process.argv.slice(2);
if (parts.length !== Number(process.env.STATIC_DOCS_SHARD_COUNT)) {
  throw new Error('Missing Android version manifest shard');
}
const directory = createHash('sha256').update(await readFile('.static-docs/doc-sources.json')).digest('hex');
const pages = new Map();
for (const file of parts) {
  const part = JSON.parse(await readFile(file, 'utf8'));
  if (part.version !== 1 || part.directory !== directory || part.androidMarkdownVersion !== androidMarkdownVersion) {
    throw new Error(`Inconsistent directory or export version: ${file}`);
  }
  for (const [route, hash] of Object.entries(part.pages)) {
    if (pages.has(route)) throw new Error(`Duplicate Android Markdown route: ${route}`);
    pages.set(route, hash);
  }
}
await writeFile('.static-docs/doc-versions.json', JSON.stringify({
  version: 1,
  androidMarkdownVersion,
  directory,
  pages: Object.fromEntries([...pages.keys()].sort().map(route => [route, pages.get(route)])),
}));
