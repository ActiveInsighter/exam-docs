import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLOUDFLARE_DYNAMIC_REDIRECT_LIMIT = 100;

function countSplats(value) {
  return (value.match(/\*/g) ?? []).length;
}

export function buildCloudflareRedirects(rewrites) {
  if (!Array.isArray(rewrites)) {
    throw new Error('Expected an EdgeOne rewrite array to translate for Cloudflare.');
  }
  if (rewrites.length > CLOUDFLARE_DYNAMIC_REDIRECT_LIMIT) {
    throw new Error(
      `Cloudflare Static Assets supports at most ${CLOUDFLARE_DYNAMIC_REDIRECT_LIMIT} dynamic _redirects rules; got ${rewrites.length}.`,
    );
  }

  const lines = [
    '# Generated from .static-docs/edgeone.json by scripts/prepare-cloudflare-static-assets.mjs.',
    '# HTTP 200 rules are internal proxy rewrites: the browser URL stays unchanged.',
  ];

  for (const rewrite of rewrites) {
    const source = rewrite?.source;
    const destination = rewrite?.destination;
    if (typeof source !== 'string' || typeof destination !== 'string') {
      throw new Error(`Invalid rewrite entry: ${JSON.stringify(rewrite)}`);
    }
    if (!source.startsWith('/') || !destination.startsWith('/')) {
      throw new Error(`Cloudflare proxy rewrites must stay on-site: ${source} -> ${destination}`);
    }
    if (countSplats(source) > 1) {
      throw new Error(`Cloudflare _redirects supports only one splat per source: ${source}`);
    }
    lines.push(`${source} ${destination} 200`);
  }

  return `${lines.join('\n')}\n`;
}

export const SPECULATION_RULES_PATH = '/speculation-rules.json';

/*
 * Cloudflare Speed Brain adds `Speculation-Rules: "/cdn-cgi/speculation"` to
 * every page, a document rule matching all same-origin links. Chromium keeps a
 * speculation candidate for each anchor it has seen, and a candidate keeps its
 * removed <a> alive, so every client-side navigation leaked the whole previous
 * page (measured: 117k retained DOM nodes after nine navigations, about 13k
 * without the rule). Mobile browsers crashed after a few page switches.
 *
 * Speed Brain never overrides a Speculation-Rules header the origin already
 * sends, so the pages point at an empty rule set of their own instead.
 * Next.js link prefetching (on intent) is unaffected.
 */
export function buildSpeculationRules() {
  return `${JSON.stringify({ prefetch: [], prerender: [] })}\n`;
}

export function buildCloudflareHeaders() {
  return [
    '# Explicit UTF-8 charset for direct Markdown views served by Workers Static Assets.',
    '/*.md',
    '  Content-Type: text/markdown; charset=utf-8',
    '',
    '/doc-versions.json',
    '  Cache-Control: public, max-age=0, must-revalidate',
    '',
    '# Opt out of Cloudflare Speed Brain document rules (they retain removed links and leak',
    '# every previous page on client-side navigation); see buildSpeculationRules().',
    '/*',
    `  Speculation-Rules: "${SPECULATION_RULES_PATH}"`,
    '',
    SPECULATION_RULES_PATH,
    '  Content-Type: application/speculationrules+json',
    '',
  ].join('\n');
}

export function buildCloudflareAssetsIgnore() {
  return [
    '# EdgeOne deployment metadata is not a public Cloudflare asset.',
    'edgeone.json',
    '',
  ].join('\n');
}

export async function prepareCloudflareStaticAssets(outputRoot = path.resolve('.static-docs')) {
  const edgeOneConfigPath = path.join(outputRoot, 'edgeone.json');
  const redirectsPath = path.join(outputRoot, '_redirects');
  const assetsIgnorePath = path.join(outputRoot, '.assetsignore');
  const headersPath = path.join(outputRoot, '_headers');
  const notFoundPath = path.join(outputRoot, '404.html');
  const speculationRulesPath = path.join(outputRoot, SPECULATION_RULES_PATH.slice(1));

  const edgeOneConfig = JSON.parse(await readFile(edgeOneConfigPath, 'utf8'));
  const redirects = buildCloudflareRedirects(edgeOneConfig.rewrites);

  await stat(notFoundPath);
  await Promise.all([
    writeFile(redirectsPath, redirects, 'utf8'),
    writeFile(assetsIgnorePath, buildCloudflareAssetsIgnore(), 'utf8'),
    writeFile(headersPath, buildCloudflareHeaders(), 'utf8'),
    writeFile(speculationRulesPath, buildSpeculationRules(), 'utf8'),
  ]);

  console.log(`[cloudflare-assets] Wrote ${redirectsPath}.`);
  console.log(`[cloudflare-assets] Wrote ${headersPath} with UTF-8 Markdown Content-Type and an empty Speculation-Rules set.`);
  console.log('[cloudflare-assets] Prepared Cloudflare Static Assets metadata from the EdgeOne route config.');
  console.log('[cloudflare-assets] Confirmed 404.html for not_found_handling=404-page.');
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  await prepareCloudflareStaticAssets();
}
