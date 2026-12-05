import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import { getShortDocSlugPath } from '../lib/doc-paths.mjs';
import { buildStaticMarkdownDocument } from '../scripts/static-docs-markdown.mjs';
import { findFormulaErrors } from './helpers/formula-errors';

const root = join(process.cwd(), 'content/docs/math/core-questions');
const markdownParser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

function codeBlockLines(node: { type: string; position?: { start: { line: number } }; children?: readonly unknown[] }): number[] {
  return node.type === 'code' ? [node.position?.start.line ?? 0] :
    (node.children ?? []).flatMap((child) => codeBlockLines(child as Parameters<typeof codeBlockLines>[0]));
}

function pagesIn(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = join(directory, entry.name);
    return entry.isDirectory() ? pagesIn(file) : entry.name.endsWith('.mdx') ? [file] : [];
  });
}

describe('Graduate mathematics core questions', () => {
  it('replaces the collection inside mock exams with a separate mathematics collection', () => {
    expect(existsSync(join(process.cwd(), 'content/docs/math/exam/core-questions'))).toBe(false);
    const math = JSON.parse(readFileSync(join(root, '../meta.json'), 'utf8'));
    const exams = JSON.parse(readFileSync(join(root, '../exam/meta.json'), 'utf8'));
    expect(math.pages).toContain('core-questions');
    expect(JSON.parse(readFileSync(join(root, 'meta.json'), 'utf8')).title).toBe('真题核心题目');
    expect(exams.pages).not.toContain('core-questions');
    expect(readFileSync(join(root, '../index.mdx'), 'utf8')).toContain('/docs/math/core-questions');
    expect(readFileSync(join(root, '../exam/index.mdx'), 'utf8')).not.toContain('(./core-questions/)');
  });

  for (const [subject, questionCount, topicCount] of [
    ['01-高等数学', 955, 47],
    ['02-线性代数', 250, 19],
    ['03-概率论与数理统计', 220, 16],
  ] as const) {
    it(`renders every imported question, solution, formula and image in ${subject}`, async () => {
      const pages = pagesIn(join(root, subject));
      expect(pages).toHaveLength(topicCount + 1);
      let total = 0;
      const renderErrors: string[] = [];
      for (const page of pages) {
        const content = readFileSync(page, 'utf8');
        const { markdown, androidMarkdown } = await buildStaticMarkdownDocument(page, page.slice(join(process.cwd(), 'content/docs').length + 1));
        // This math collection has no authored code blocks. Check the final
        // Markdown, not just its MDX source: wrapper removal can create code.
        expect(codeBlockLines(markdownParser.parse(androidMarkdown)), page).toEqual([]);
        expect(codeBlockLines(markdownParser.parse(markdown)), page).toEqual([]);
        const questions = [...content.matchAll(/<Question\b[^>]*>([\s\S]*?)<\/Question>/gu)];
        expect(content.match(/<Question\b/gu)?.length ?? 0, page).toBe(questions.length);
        expect([...content.matchAll(/<Question\b[^>]*id="([^"]+)"/gu)].every((match) => match[1].startsWith('core-1102-')), page).toBe(true);
        for (const [, question] of questions) {
          expect(question, page).toMatch(/<Solution>\s*\S[\s\S]*<\/Solution>/u);
          for (const [, , payload] of question.matchAll(/<(Solution|Option)(?: correct)?>([\s\S]*?)<\/\1>/gu)) {
            // Rich solutions interleave prose and formulas with Steps, Tabs and
            // Callout wrappers, which the Markdown download intentionally removes.
            for (const line of payload.split(/\r?\n/u).map((line) => line.trim())
              .map((line) => line.replace(/<\/?(?:Steps?|Tabs?|Callout|Accordions?)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gu, '').trim())
              .filter(Boolean)) {
              expect(markdown, `${page}: downloadable answer, explanation or option`).toContain(line);
            }
          }
        }
        total += questions.length;
        for (const [image] of content.matchAll(/\/img\/[^\s)"'>]+/gu)) {
          expect(existsSync(join(process.cwd(), 'public', image)), `${page}: ${image}`).toBe(true);
        }
        try {
          const errors = findFormulaErrors(content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, ''));
          if (errors.length > 0) renderErrors.push(`${page}: ${errors.join('; ')}`);
        } catch (error) {
          renderErrors.push(`${page}: ${String(error)}`);
        }
      }
      expect(total).toBe(questionCount);
      expect(renderErrors).toEqual([]);
    }, 120_000);
  }

  it('keeps every subject, module and topic reachable through the sidebar', () => {
    const visit = (directory: string) => {
      const meta = JSON.parse(readFileSync(join(directory, 'meta.json'), 'utf8'));
      const children = readdirSync(directory, { withFileTypes: true });
      const expected = children.filter((entry) => entry.isDirectory() || entry.name.endsWith('.mdx'))
        .map((entry) => entry.name.replace(/\.mdx$/u, ''));
      expect(meta.pages.slice().sort(), directory).toEqual(expected.sort());
      for (const entry of children.filter((item) => item.isDirectory())) visit(join(directory, entry.name));
    };
    visit(root);
  });

  it('links collection and subject entry pages to generated document routes', () => {
    const routes = new Set(pagesIn(root).map((page) =>
      `/docs/${getShortDocSlugPath(page.slice(join(process.cwd(), 'content/docs').length + 1))}`,
    ));
    for (const page of pagesIn(root).filter((page) => page.endsWith('/index.mdx'))) {
      for (const [, href] of readFileSync(page, 'utf8').matchAll(/\]\(([^)]+)\)/gu)) {
        expect(routes.has(href), `${page}: ${href}`).toBe(true);
      }
    }
  });
});
