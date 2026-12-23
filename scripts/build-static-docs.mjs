import { parallelBuild } from './parallel-build.mjs';
import { buildStaticTree } from './build-static-tree.mjs';
import { createHash } from 'node:crypto';
import { cp, link, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { cpus, freemem, totalmem } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import nextEnv from '@next/env';
import { androidMarkdownVersion } from '../lib/markdown-export.mjs';
import { computeStaticBuildId } from './static-build-id.mjs';
import { shouldIncludeInStaticDocsProject } from './static-docs-config.mjs';
import {
  isStaticDocSourceFile,
} from './static-docs-markdown.mjs';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, '..');
const staticOutputRoot = path.join(projectRoot, '.static-docs');
const staticStageRoot = path.join(projectRoot, '.static-docs-stage');
const staticSearchRoot = path.join(projectRoot, '.static-search-output');

// Tailwind respects this ignore file when scanning the isolated project.
// Without it restored .next/cache files become accidental utility sources.
const projectEntries = [
  '.gitignore',
  'app',
  'components',
  'content',
  'lib',
  'public',
  'styles',
  '.source',
  'next-env.d.ts',
  'package.json',
  'postcss.config.mjs',
  'source.config.ts',
  'tsconfig.json',
];

async function exists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

function formatSeconds(ms) {
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatMiB(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
}

function getShardCoordinates() {
  const shardCount = Number.parseInt(process.env.STATIC_DOCS_SHARD_COUNT ?? '1', 10);
  const shardIndex = Number.parseInt(process.env.STATIC_DOCS_SHARD_INDEX ?? '0', 10);
  if (!Number.isInteger(shardCount) || shardCount < 1) {
    throw new Error(`Invalid static docs shard count: ${shardCount}.`);
  }
  if (!Number.isInteger(shardIndex) || shardIndex < 0 || shardIndex >= shardCount) {
    throw new Error(`Invalid static docs shard ${shardIndex}/${shardCount}.`);
  }
  return { shardCount, shardIndex };
}

// Isolated Next builds need every local image: Fumadocs/remark-image reads
// PNG dimensions during prerender, even for routes owned by other shards.
// Hard links avoid copying large public trees (100+ MiB in exam-docs) to each
// stage, while preserving normal file paths and reading behavior. This stage
// never modifies public files. Cross-device/permission failures fall back to
// the original byte-for-byte copy.
async function hardlinkPublicDirectory(sourceRoot, targetRoot) {
  await mkdir(targetRoot, { recursive: true });
  for (const entry of await readdir(sourceRoot, { withFileTypes: true })) {
    const from = path.join(sourceRoot, entry.name);
    const to = path.join(targetRoot, entry.name);
    if (entry.isDirectory()) {
      await hardlinkPublicDirectory(from, to);
    } else if (entry.isFile()) {
      try {
        await link(from, to);
      } catch (error) {
        if (!['EXDEV', 'EPERM', 'EOPNOTSUPP', 'EMLINK', 'ENOSYS'].includes(error?.code)) throw error;
        await cp(from, to);
      }
    } else {
      await cp(from, to, { recursive: true });
    }
  }
}

async function copyProjectEntry(stageRoot, relativePath) {
  const sourcePath = path.join(projectRoot, relativePath);
  if (!(await exists(sourcePath))) return;

  const destinationPath = path.join(stageRoot, relativePath);
  const sourceStat = await stat(sourcePath);

  if (sourceStat.isDirectory()) {
    if (relativePath === 'public') {
      await hardlinkPublicDirectory(sourcePath, destinationPath);
      return;
    }
    await cp(sourcePath, destinationPath, {
      recursive: true,
      filter: (candidatePath) => {
        const candidateRelativePath = path.relative(projectRoot, candidatePath).split(path.sep).join('/');
        return shouldIncludeInStaticDocsProject(candidateRelativePath);
      },
    });
    return;
  }

  await mkdir(path.dirname(destinationPath), { recursive: true });
  await cp(sourcePath, destinationPath);
}

async function cleanStagePreservingBuildCache(stageRoot) {
  await mkdir(stageRoot, { recursive: true });

  for (const entry of await readdir(stageRoot, { withFileTypes: true })) {
    if (entry.name === '.next') continue;
    await rm(path.join(stageRoot, entry.name), { recursive: true, force: true });
  }

  const nextRoot = path.join(stageRoot, '.next');
  if (!(await exists(nextRoot))) return;

  for (const entry of await readdir(nextRoot, { withFileTypes: true })) {
    if (entry.name === 'cache') continue;
    await rm(path.join(nextRoot, entry.name), { recursive: true, force: true });
  }
}

async function prepareStage(stageRoot) {
  for (const entry of projectEntries) {
    await copyProjectEntry(stageRoot, entry);
  }

  await cp(
    path.join(projectRoot, 'scripts', 'static-root-layout.tsx'),
    path.join(stageRoot, 'app', 'layout.tsx'),
  );

  await mkdir(path.join(stageRoot, 'scripts'), { recursive: true });
  await cp(
    path.join(projectRoot, 'next.config.static.mjs'),
    path.join(stageRoot, 'next.config.mjs'),
  );
  await cp(
    path.join(projectRoot, 'scripts', 'static-docs-config.mjs'),
    path.join(stageRoot, 'scripts', 'static-docs-config.mjs'),
  );
}

function runProcess(command, args, { cwd, env, label }) {
  const startedAt = Date.now();
  const useShell = process.platform === 'win32' && path.extname(command).toLowerCase() === '.cmd';

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      shell: useShell,
      stdio: 'inherit',
    });

    child.once('error', reject);
    child.once('exit', (code, signal) => {
      const durationMs = Date.now() - startedAt;
      if (code === 0) {
        console.log(`[timing] ${label}=${formatSeconds(durationMs)}`);
        resolve({ durationMs });
        return;
      }

      reject(
        new Error(
          `${label} failed${signal ? ` with ${signal}` : ` with exit code ${code}`}.`,
        ),
      );
    });
  });
}

function runNextBuild(stageRoot, buildId) {
  const nextCommand = path.join(
    projectRoot,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'next.cmd' : 'next',
  );

  return runProcess(nextCommand, ['build'], {
    cwd: stageRoot,
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: '1',
      STATIC_DOCS_BUILD: '1',
      STATIC_DOCS_BUILD_ID: buildId,
    },
    label: 'next_static_build_turbopack',
  });
}

async function runSearchBuild(outputRoot) {
  await rm(outputRoot, { recursive: true, force: true });
  await mkdir(outputRoot, { recursive: true });

  return runProcess(
    process.execPath,
    [path.join(projectRoot, 'scripts', 'build-search-index.mjs'), path.join(outputRoot, 'search-index.json')],
    {
      cwd: projectRoot,
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: '1',
      },
      label: 'zbsearch_build',
    },
  );
}

async function walkFiles(directory) {
  if (!(await exists(directory))) return [];

  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(filePath)));
    } else if (entry.isFile()) {
      files.push(filePath);
    }
  }
  return files;
}

// Both directories reside under the same project root in CI, so an atomic
// rename avoids copying every HTML, image and static chunk twice. Keep a
// cross-device fallback for unusual local build directory mounts.
async function moveStaticExport(sourceRoot, destinationRoot) {
  try {
    await rename(sourceRoot, destinationRoot);
    console.log('[static-docs] Reused export files via an atomic directory move.');
  } catch (error) {
    if (error?.code !== 'EXDEV') throw error;
    await cp(sourceRoot, destinationRoot, { recursive: true });
    await rm(sourceRoot, { recursive: true, force: true });
    console.log('[static-docs] Cross-device output; copied export files instead.');
  }
}

async function copyDirectoryContents(sourceRoot, destinationRoot) {
  for (const entry of await readdir(sourceRoot, { withFileTypes: true })) {
    const sourcePath = path.join(sourceRoot, entry.name);
    const destinationPath = path.join(destinationRoot, entry.name);
    await cp(sourcePath, destinationPath, { recursive: entry.isDirectory() });
  }
}

async function generateStaticMarkdownRoutes(outputRoot) {
  const contentRoot = path.join(projectRoot, 'content', 'docs');
  const sourceFiles = (await walkFiles(contentRoot)).filter((filePath) =>
    isStaticDocSourceFile(filePath),
  );

  // Spread both reader formats across the existing CI runners. Sort first:
  // readdir order is not guaranteed to match between independent checkouts.
  const { shardIndex, shardCount } = getShardCoordinates();
  const files = process.env.STATIC_DOCS_SHARD_MARKDOWN === '1'
    ? sourceFiles.sort().filter((_, i) => i % shardCount === shardIndex)
    : sourceFiles;
  const pages = new Map();

  const documents = await parallelBuild(
    new URL('./static-docs-markdown.mjs', import.meta.url).href,
    'buildStaticMarkdownDocument',
    files.map(file => [file, path.relative(contentRoot, file).split(path.sep).join('/')]),
  );
  for (const { outputPath, markdown, androidMarkdown } of documents) {
    const destinationPath = path.join(outputRoot, outputPath);

    await mkdir(path.dirname(destinationPath), { recursive: true });
    await writeFile(destinationPath, markdown);
    const androidPath = path.join(outputRoot, 'android', outputPath);
    await mkdir(path.dirname(androidPath), { recursive: true });
    await writeFile(androidPath, androidMarkdown);
    const route = `/${outputPath.slice(0, -'.md'.length)}`;
    if (pages.has(route)) throw new Error(`Duplicate Android Markdown route: ${route}`);
    pages.set(route, createHash('sha256').update(androidMarkdown).digest('hex'));
  }

  if (pages.size === 0) {
    throw new Error('No documentation sources found for static markdown generation.');
  }

  // In distributed builds the merge job combines these partial version maps.
  const directory = await readFile(path.join(outputRoot, 'doc-sources.json'));
  await writeFile(path.join(outputRoot, 'doc-versions.json'), JSON.stringify({
    version: 1,
    androidMarkdownVersion,
    directory: createHash('sha256').update(directory).digest('hex'),
    pages: Object.fromEntries([...pages.keys()].sort().map((route) => [route, pages.get(route)])),
  }));
  return pages.size;
}

async function summarizeOutput(outputRoot) {
  const files = await walkFiles(outputRoot);
  let bytes = 0;
  let largestFile = null;

  for (const filePath of files) {
    const size = (await stat(filePath)).size;
    bytes += size;
    if (!largestFile || size > largestFile.size) {
      largestFile = { path: filePath, size };
    }
  }

  return {
    bytes,
    files: files.length,
    largestFile,
  };
}

function logRunnerResources() {
  console.log(
    `[static-docs] Runner resources: ${cpus().length} logical CPUs; ` +
      `${formatMiB(totalmem())} total memory; ${formatMiB(freemem())} free memory.`,
  );
}

async function main() {
  // The isolated Next project does not copy .env files. Load the root config
  // before hashing/building so local exports and CI inline the same values.
  nextEnv.loadEnvConfig(projectRoot, false);
  const totalStartedAt = Date.now();
  const stageRoot = staticStageRoot;
  const { shardCount, shardIndex } = getShardCoordinates();
  const ownsGlobalAssets = shardCount === 1 || shardIndex === 0;
  const buildId = process.env.STATIC_DOCS_BUILD_ID || (await computeStaticBuildId(projectRoot));

  console.log(
    `[static-docs] Shard ${shardIndex}/${shardCount}; global search owner: ${ownsGlobalAssets ? 'yes' : 'no'}.`,
  );
  console.log(`[static-docs] Shared build id: ${buildId}.`);

  try {
    await cleanStagePreservingBuildCache(stageRoot);
    const cacheState = (await exists(path.join(stageRoot, '.next', 'cache')))
      ? 'warm candidate'
      : 'cold';
    console.log(`[static-docs] Next build cache state: ${cacheState}.`);

    const prepareStartedAt = Date.now();
    await prepareStage(stageRoot);
    await buildStaticTree(stageRoot);
    console.log(`[timing] prepare_static_stage=${formatSeconds(Date.now() - prepareStartedAt)}`);
    logRunnerResources();

    // Search is independent from the Next export. Shard 0 overlaps it with SSG;
    // the other shards skip global work entirely because their payload contains
    // only uniquely-owned rendered documentation routes.
    const buildStartedAt = Date.now();
    const nextPromise = runNextBuild(stageRoot, buildId);
    const searchPromise = ownsGlobalAssets ? runSearchBuild(staticSearchRoot) : Promise.resolve(null);
    const [nextTiming, searchTiming] = await Promise.all([nextPromise, searchPromise]);
    const buildDurationMs = Date.now() - buildStartedAt;
    logRunnerResources();
    console.log(`[timing] parallel_build_wall=${formatSeconds(buildDurationMs)}`);
    if (searchTiming) {
      console.log(
        `[timing] parallel_build_sum=${formatSeconds(nextTiming.durationMs + searchTiming.durationMs)}`,
      );
    } else {
      console.log('[timing] global_search_skipped=1');
    }

    const assembleStartedAt = Date.now();
    await rm(staticOutputRoot, { recursive: true, force: true });
    await moveStaticExport(path.join(stageRoot, 'out'), staticOutputRoot);
    if (ownsGlobalAssets) await copyDirectoryContents(staticSearchRoot, staticOutputRoot);
    console.log(`[timing] assemble_static_and_search=${formatSeconds(Date.now() - assembleStartedAt)}`);

    const markdownStartedAt = Date.now();
    const markdownCount = ownsGlobalAssets || process.env.STATIC_DOCS_SHARD_MARKDOWN === '1'
      ? await generateStaticMarkdownRoutes(staticOutputRoot)
      : 0;
    console.log(`[timing] direct_markdown_build=${formatSeconds(Date.now() - markdownStartedAt)}`);

    const summaryStartedAt = Date.now();
    const summary = await summarizeOutput(staticOutputRoot);
    console.log(`[timing] static_output_scan=${formatSeconds(Date.now() - summaryStartedAt)}`);

    console.log(
      `[static-docs] Published ${summary.files} static files (${formatMiB(summary.bytes)}).`,
    );
    console.log(`[static-docs] Generated ${markdownCount} direct markdown routes.`);
    console.log(
      `[static-docs] Largest file: ${formatMiB(summary.largestFile.size)} ${path.relative(
        projectRoot,
        summary.largestFile.path,
      )}`,
    );
    console.log(`[timing] static_package_total=${formatSeconds(Date.now() - totalStartedAt)}`);
  } finally {
    await cleanStagePreservingBuildCache(stageRoot);
    await rm(staticSearchRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error('[static-docs] Build failed.', error);
  process.exitCode = 1;
});
