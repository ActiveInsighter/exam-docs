import { toMarkdown } from 'mdast-util-to-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
const spacingEntities = /(?<!\\)[ \t]*(?:&(?:nbsp|ensp|emsp|emsp13|emsp14|numsp|puncsp|thinsp|hairsp|MediumSpace|ThinSpace|VeryThinSpace|NonBreakingSpace|#0*(?:160|5760|819[2-9]|820[0-2]|8239|8287|12288)|#x0*(?:a0|1680|200[0-9a]|202f|205f|3000));[ \t]*)+/giu;
const legacyBgpPageCitation = '（该知识点在谢希仁计算机网络第 8 版第 169～171 页中有介绍）';

function headingText(node) {
  return node.value ?? node.children?.map(headingText).join('') ?? '';
}

function normalizeHeading(text) {
  return text.trim().replace(/\s+/gu, ' ');
}

function absoluteImageUrl(url, pageUrl) {
  if (!url || /^[a-z][a-z\d+.-]*:|^[?#]/iu.test(url)) return url;
  try {
    return new URL(url, pageUrl).href.replace(/[()]/gu, (character) => character === '(' ? '%28' : '%29');
  } catch {
    return url;
  }
}

export function cleanDocumentMarkdown(markdown, title, pageUrl) {
  const tree = parser.parse(markdown);
  const imageReferences = new Set();
  const definitions = [];
  const edits = [];

  function replace(node, replacement) {
    edits.push({ start: node.position.start.offset, end: node.position.end.offset, replacement });
  }

  function source(node) {
    return markdown.slice(node.position.start.offset, node.position.end.offset);
  }

  function rewriteImageDestination(node) {
    const url = absoluteImageUrl(node.url, pageUrl);
    if (url !== node.url) replace(node, toMarkdown({ ...node, url }).trimEnd());
  }

  function visit(node) {
    if (node.type === 'image') {
      rewriteImageDestination(node);
    } else if (node.type === 'imageReference') {
      imageReferences.add(node.identifier);
    } else if (node.type === 'definition') {
      definitions.push(node);
    } else if (node.type === 'text') {
      const raw = source(node);
      const start = node.position.start.offset;
      const cleaned = raw.replace(spacingEntities, (match, offset) => {
        const before = markdown[start + offset - 1];
        const after = markdown[start + offset + match.length];
        return before && after && !/\s/u.test(before) && !/\s/u.test(after) ? ' ' : '';
      }).replaceAll(legacyBgpPageCitation, '');
      if (cleaned !== raw) replace(node, cleaned);
    }
    for (const child of node.children ?? []) visit(child);
  }

  let previous;
  let atStart = true;
  for (const node of tree.children) {
    if (atStart && node.type === 'heading' && node.depth === 1 && normalizeHeading(headingText(node)) === normalizeHeading(title)) {
      replace(node, '');
      continue;
    }
    atStart = false;
    if (node.type === 'paragraph' && source(node) === '**【解析】**' && previous?.type === 'paragraph' && source(previous) === '**解析：**') {
      edits.push({ start: previous.position.end.offset, end: node.position.end.offset, replacement: '' });
    } else {
      visit(node);
    }
    previous = node;
  }

  for (const definition of definitions) {
    if (imageReferences.has(definition.identifier)) rewriteImageDestination(definition);
  }

  const parts = [];
  let offset = 0;
  for (const { start, end, replacement } of edits.sort((left, right) => left.start - right.start)) {
    parts.push(markdown.slice(offset, start), replacement);
    offset = end;
  }
  return (parts.join('') + markdown.slice(offset)).trim();
}
