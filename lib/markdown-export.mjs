import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMdx from 'remark-mdx';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { questionRevision } from './question-revision.mjs';
import path from 'node:path';
import { getShortDocSlugPath } from './doc-paths.mjs';
import { exportQuestionMarkdown } from './question-markdown.mjs';
import { cleanDocumentMarkdown } from './clean-document-markdown.mjs';
import { getSiteOrigin } from './site-origin.mjs';

export function splitFrontmatter(content) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
  if (!match) return { frontmatter: '', body: content };

  return { frontmatter: match[1], body: content.slice(match[0].length) };
}

export function parseFrontmatterTitle(frontmatter) {
  const match = /^title:\s*(.+)$/m.exec(frontmatter);
  if (!match) return null;

  return match[1].trim().replace(/^["']|["']$/g, '').trim();
}

function countUnbalancedDelimiters(text) {
  let depth = 0;
  for (const character of text) {
    if (character === '{' || character === '(' || character === '[') depth += 1;
    if (character === '}' || character === ')' || character === ']') depth -= 1;
  }
  return depth;
}

const JSX_OPEN_TAG = /^<([A-Z][\w.-]*)((?:\s[^<>]*)?)\/?>/;
const JSX_CLOSE_TAG = /^<\/[A-Z][\w.-]*>/;
const JSX_TRAILING_CLOSE_TAGS = /(?:\s*<\/[A-Z][\w.-]*>)+\s*$/;
const JSX_COMMENT_LINE = /^\{\/\*.*\*\/\}$/;
// Labels keep question structure readable once the wrapper tags are gone.
const JSX_LABELS = new Map([
  ['ExamAnswer', '答案：'],
  ['ExamExplanation', '解析：'],
]);

function isJsxComponentLine(trimmedLine) {
  return /^<\/?[A-Z][\w.-]*(\s|>|\/>)/.test(trimmedLine);
}

/**
 * Scan JSX tag text for the `>` that closes the opening tag, skipping quoted
 * strings and `{...}` attribute expressions. Returns the scanner state so a
 * tag whose attributes span several lines can be followed line by line.
 */
function scanJsxTag(text, state = { depth: 0, quote: null }) {
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (state.quote) {
      if (character === state.quote) state.quote = null;
      continue;
    }
    if (character === '"' || character === "'" || character === '`') state.quote = character;
    else if (character === '{') state.depth += 1;
    else if (character === '}') state.depth -= 1;
    else if (character === '>' && state.depth === 0) return { ...state, closed: true };
  }
  return { ...state, closed: false };
}

function getJsxAttribute(attributes, name) {
  const match = new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return match ? (match[1] ?? match[2]) : undefined;
}

/**
 * Turn a line that starts with a JSX component tag into plain markdown.
 * Wrapper tags are dropped but the text between them is kept, so
 * `<ExamOption>A. foo</ExamOption>` becomes `A. foo`.
 */
function unwrapJsxComponentLine(trimmedLine) {
  let rest = trimmedLine;
  let label;

  for (;;) {
    const close = JSX_CLOSE_TAG.exec(rest);
    if (close) {
      rest = rest.slice(close[0].length).trimStart();
      continue;
    }

    const open = JSX_OPEN_TAG.exec(rest);
    if (!open) break;

    const [tag, name, attributes] = open;
    if (!tag.endsWith('/>')) {
      label ??=
        JSX_LABELS.get(name) ??
        getJsxAttribute(attributes, 'title') ??
        (name === 'Tab' ? getJsxAttribute(attributes, 'value') : undefined);
    }
    rest = rest.slice(tag.length).trimStart();
  }

  // A tag we cannot parse on one line (for example attributes spread over
  // several lines) is dropped, matching the previous behaviour.
  if (/^<\/?[A-Z]/.test(rest)) return [];

  const text = rest.replace(JSX_TRAILING_CLOSE_TAGS, '').trim();
  if (label) return [text ? `**${label}** ${text}` : `**${label}**`];
  return text ? [text] : [];
}

/**
 * Remove MDX module syntax (import/export statements), JSX comments and
 * component wrapper tags while preserving markdown content, math delimiters,
 * text nested inside components, and fenced code blocks untouched.
 */
export function stripMdxRuntimeSyntax(body, options) {
  const lines = exportQuestionMarkdown(body, options).split(/\r?\n/);
  const kept = [];
  let codeFence = null;
  let mathFence = null;
  let statementDepth = 0;
  // Scanner state while inside an opening tag whose attributes span lines.
  let openTag = null;

  for (const line of lines) {
    const trimmed = line.trim();

    if (openTag) {
      const state = scanJsxTag(line, openTag);
      openTag = state.closed ? null : state;
      continue;
    }

    const fence = /^ {0,3}(`{3,}|~{3,})(.*)/.exec(line);
    if (codeFence) {
      if (fence && fence[1][0] === codeFence[0] && fence[1].length >= codeFence.length && !fence[2].trim()) codeFence = null;
      kept.push(line);
      continue;
    }
    if (fence) {
      codeFence = fence[1];
      kept.push(line);
      continue;
    }
    const dollars = /^ {0,3}(\${2,})[ \t]*$/u.exec(line)?.[1];
    if (mathFence || dollars) {
      if (!mathFence) mathFence = dollars;
      else if (dollars?.length >= mathFence.length) mathFence = null;
      kept.push(line);
      continue;
    }
    // Component expansion adds paragraph boundaries; avoid excessive blank lines.
    if (!trimmed && kept.at(-1)?.trim() === '') continue;

    if (statementDepth > 0) {
      statementDepth += countUnbalancedDelimiters(line);
      if (statementDepth <= 0) statementDepth = 0;
      continue;
    }

    if (/^(import|export)[\s{(]/.test(trimmed)) {
      statementDepth = countUnbalancedDelimiters(line);
      continue;
    }

    if (JSX_COMMENT_LINE.test(trimmed)) continue;

    // `<MathPlot2D` followed by attributes on later lines: drop the whole tag.
    if (/^<[A-Z][\w.-]*(\s|$)/.test(trimmed)) {
      const state = scanJsxTag(trimmed.slice(1));
      if (!state.closed) {
        openTag = state;
        continue;
      }
    }

    if (isJsxComponentLine(trimmed)) {
      kept.push(...unwrapJsxComponentLine(trimmed));
      continue;
    }

    // Multi-line components close at the end of their last text line.
    kept.push(trimmed.endsWith('>') ? line.replace(JSX_TRAILING_CLOSE_TAGS, '') : line);
  }

  return kept.join('\n');
}

/**
 * Render a source document as standalone Markdown, shared by static downloads
 * and the LLM route through `lib/get-llm-text.ts`.
 */
export async function renderStaticMarkdown(content, { title, url }) {
  const { body } = splitFrontmatter(content);
  const source = prepareMarkdownBody(body);
  const markdown = stripMdxRuntimeSyntax(source, { markdownImages: true }).trim();
  const pageUrl = new URL(`${url.replace(/\/+$/, '')}/`, getSiteOrigin());
  const cleanedBody = cleanDocumentMarkdown(markdown, title, pageUrl);

  return `# ${title} (${url})\n\n${cleanedBody}\n`;
}


export { androidMarkdownVersion } from './android-markdown-version.mjs';

function resolveAndroidDocLink(link, sourcePath) {
  if (!/^\.{1,2}\//u.test(link)) return link;
  const [, pathname, suffix] = /^([^?#]+)(.*)$/u.exec(link);
  let decodedPath;
  try {
    decodedPath = decodeURI(pathname);
  } catch {
    return link;
  }
  const sourceDirectory = path.posix.dirname(sourcePath.replace(/^\/+/, ''));
  const resolved = path.posix.resolve('/docs', sourceDirectory, decodedPath);
  if (resolved === '/docs') return '/docs' + suffix;
  if (!resolved.startsWith('/docs/')) return link;

  const slug = getShortDocSlugPath(resolved.slice('/docs/'.length));
  const encoded = slug.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return `/docs${encoded ? `/${encoded}` : ''}${suffix}`;
}

const questionParser = unified().use(remarkParse).use(remarkMdx).use(remarkGfm).use(remarkMath);
const wrappers = new Set(['Question', 'Option', 'Solution', 'Steps', 'Step',
  'Tabs', 'Tab', 'Callout', 'Accordions', 'Accordion', 'Card', 'Cards', 'CardStep', 'CardSteps',
  'ExamQuestion', 'ExamAnswer', 'ExamChoices', 'ExamOption', 'ExamExplanation']);
const mightNeedUnindent = /^ {4,}\S/mu;

function prepareMarkdownBody(body, tree) {
  if (!mightNeedUnindent.test(body) || !/<[A-Z][\w.]*(?:\s|>)/u.test(body)) return body;
  return unindentComponentContent(body, tree ?? questionParser.parse(body));
}

/**
 * MDX accepts indentation inside a flow component as layout whitespace.
 * After export removes the component, CommonMark interprets that same
 * indentation as a code block. Move only MDX-parsed blocks that were direct
 * children of the flattened wrappers, keeping relative indentation within
 * a list, math block or fenced code block intact.
 */
function unindentComponentContent(body, tree) {
  const lines = body.split('\n');
  function visit(parent, inWrapper = false) {
    for (const child of parent.children ?? []) {
      if (child.type === 'mdxJsxFlowElement' && wrappers.has(child.name)) {
        // A tab's opening tag can turn into a standalone Markdown label.
        // Move it too, so its label does not become an indented code block.
        const first = child.position.start.line - 1;
        lines[first] = lines[first].trimStart();
        visit(child, true);
        continue;
      }
      if (child.type === 'mdxJsxFlowElement') {
        visit(child, inWrapper);
        continue;
      }
      if (!inWrapper || !child.position) continue;
      const { start, end } = child.position;
      const width = start.column - 1;
      if (width < 4 || !/^ +$/u.test(lines[start.line - 1].slice(0, width))) continue;
      // A genuine indented code node must remain code. Fenced nodes can move
      // with their surrounding markdown, preserving indentation in the fence.
      if (child.type === 'code' && !/^(?:\x60{3,}|~{3,})/u.test(lines[start.line - 1].slice(width))) continue;
      for (let index = start.line - 1; index < end.line; index += 1) {
        const line = lines[index];
        const spaces = /^ */u.exec(line)[0].length;
        lines[index] = line.slice(Math.min(width, spaces));
      }
    }
  }
  visit(tree);
  return lines.join('\n');
}

function getQuestionRevisions(body, tree) {
  if (!/<Question[\s>]/u.test(body)) return undefined;
  const revisions = new Map();
  function visit(node) {
    if ((node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') && node.name === 'Question') {
      const id = node.attributes.find((attribute) => attribute.name === 'id')?.value;
      if (typeof id === 'string') revisions.set(id, questionRevision(node, body));
      return;
    }
    for (const child of node.children ?? []) visit(child);
  }
  visit(tree ?? questionParser.parse(body));
  return revisions;
}

export function renderAndroidMarkdown(content, { title, sourcePath }) {
  const { body } = splitFrontmatter(content);
  const tree = /<Question[\s>]/u.test(body) ? questionParser.parse(body) : undefined;
  const source = prepareMarkdownBody(body, tree);
  const cleanedBody = stripMdxRuntimeSyntax(source, {
    android: true,
    questionRevisions: getQuestionRevisions(body, tree),
    resolveLink: sourcePath ? (link) => resolveAndroidDocLink(link, sourcePath) : undefined,
  }).trim();
  if (/^#\s/u.test(cleanedBody)) return `${cleanedBody}\n`;
  return `# ${title}${cleanedBody ? `\n\n${cleanedBody}` : ''}\n`;
}
