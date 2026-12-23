import { build } from 'esbuild';
import { writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Reuse the actual Fumadocs loader (including slug/title plugins). Bundle only
// local TS and generated metadata, never document bodies or browser code.
export async function buildStaticTree(stageRoot) {
  // CI refreshes the collections during install. Local edits after npm ci
  // must be reflected in the sidebar before Next starts its own generation.
  if (process.env.GITHUB_ACTIONS !== 'true') {
    const { postInstall } = await import('fumadocs-mdx/next');
    await postInstall();
  }
  const outfile = path.join(stageRoot, 'sidebar-source.mjs');
  try {
    await build({
      entryPoints: ['lib/docs-source.ts'],
      bundle: true,
      packages: 'external',
      platform: 'node',
      format: 'esm',
      outfile,
    });
    const { source } = await import(pathToFileURL(outfile).href);
    const tree = JSON.stringify(source.getPageTree(), function sidebarFields(key, value) {
      // Internal file references are unused by Spacious.
      if (key === '$ref' && !this.root) return undefined;
      if (key === 'description' && this.type === 'page') return undefined;
      return value;
    });
    await writeFile(path.join(stageRoot, 'lib/static-tree.ts'), [
      "import type { Root } from 'fumadocs-core/page-tree';",
      `export const staticTree: Root | null = JSON.parse(${JSON.stringify(tree)});`,
      '',
    ].join('\n'));
    console.log(`[sidebar] Shared ${source.getPages().length} pages in ${Buffer.byteLength(tree)} bytes.`);
  } finally {
    await rm(outfile, { force: true });
  }
}
