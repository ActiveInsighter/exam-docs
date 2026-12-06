import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { androidMarkdownVersion } from '../lib/android-markdown-version.mjs';

const root = process.argv[2] ?? '.static-docs';
const expectedCount = Number(process.argv[3]);
const directory = await readFile(path.join(root, 'doc-sources.json'), 'utf8');
const manifest = JSON.parse(directory);
const versions = JSON.parse(await readFile(path.join(root, 'doc-versions.json'), 'utf8'));
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
if (versions.version !== 1 || versions.androidMarkdownVersion !== androidMarkdownVersion ||
    versions.directory !== sha256(directory) || Object.keys(versions.pages).length !== expectedCount) {
  throw new Error('Android reader version manifest does not match the directory or export set.');
}
if (manifest.androidMarkdownVersion !== androidMarkdownVersion) {
  throw new Error('The directory manifest does not advertise the Android export version.');
}

const urls = new Set();
function walk(nodes) {
  for (const node of nodes) {
    if (node.kind === 'folder') walk(node.children);
    else if (node.kind === 'page') urls.add(node.url);
  }
}
walk(manifest.modules);
const exports = new Set((await readdir(path.join(root, 'android'), { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
  .map((entry) => path.join(entry.parentPath, entry.name)));
if (exports.size !== expectedCount || urls.size === 0) {
  throw new Error(`Found ${exports.size} Android exports (expected ${expectedCount}) and ${urls.size} listed pages.`);
}
for (const url of urls) {
  if (!/^\/docs(?:\/[^?#]+)?$/u.test(url)) throw new Error(`Invalid document URL: ${url}`);
  const file = path.join(root, 'android', `${url.slice(1)}.md`);
  if (!exports.has(file)) throw new Error(`Missing Android document: ${file}`);
}
for (const file of exports) {
  const markdown = await readFile(file, 'utf8');
  const route = `/${path.relative(path.join(root, 'android'), file).split(path.sep).join('/').slice(0, -3)}`;
  if (versions.pages[route] !== sha256(markdown)) throw new Error(`Incorrect Android Markdown hash: ${route}`);
  if (!/^#[ \t]+/u.test(markdown)) throw new Error(`Missing Android document title: ${file}`);

  // Match the reader's directive and fence boundaries.
  let fence = null;
  let depth = 0;
  for (const [index, line] of markdown.split('\n').entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
    } else if (marker) {
      fence = marker[1];
    } else if (/^ {0,3}:::[ \t]*[\w-]+(?:[ \t].*)?$/u.test(line)) {
      if (/^ {0,3}:::question[ \t]+\{id="/u.test(line) && !/ revision="[a-f0-9]{8}"/u.test(line)) {
        throw new Error(`Missing synced question revision at ${file}:${index + 1}`);
      }
      depth += 1;
    } else if (/^ {0,3}:::[ \t]*$/u.test(line)) {
      depth -= 1;
      if (depth < 0) throw new Error(`Unmatched Android directive at ${file}:${index + 1}`);
    }
  }
  if (depth !== 0) throw new Error(`Unclosed Android directive in ${file}`);
}
console.log(`Verified ${exports.size} Android Markdown exports and ${urls.size} directory paths.`);
