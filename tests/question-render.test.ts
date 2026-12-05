import { evaluate } from '@mdx-js/mdx';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as runtime from 'react/jsx-runtime';
import rehypeKatex from 'rehype-katex';
import remarkMath from 'remark-math';
import { describe, expect, it } from 'vitest';
import { Blank, Option, Question, Solution } from '@/components/question';
import { Callout } from '@/components/mdx/callout';
import { Tab, Tabs } from '@/components/mdx/tabs';
import { Step, Steps } from 'fumadocs-ui/components/steps';
import { remarkQuestion } from '@/lib/remark-question';

async function render(source: string, path = 'test.mdx') {
  const { default: Content } = await evaluate(
    { value: source, path },
    {
      ...runtime,
      remarkPlugins: [remarkQuestion, remarkMath],
      rehypePlugins: [[rehypeKatex, { strict: 'ignore', output: 'html' }]],
    },
  );
  return renderToStaticMarkup(
    createElement(Content, { components: { Question, Option, Blank, Solution, Callout, Tab, Tabs, Step, Steps } }),
  );
}

const doc = (path: string) =>
  readFileSync(join(process.cwd(), 'content/docs', path), 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, '');

describe('question documents through the real MDX pipeline', () => {
  it('typesets formula strings in callout titles instead of showing literal TeX', () => {
    const html = renderToStaticMarkup(createElement(Callout, {
      title: '当 $0<x_n<1$ 且 $1^\\infty$',
    }));
    expect(html).toContain('data-slot="callout-title"');
    expect(html.match(/class="katex"/gu)).toHaveLength(2);
    expect(html).not.toContain('$');
  });

  it('renders both buffer formulas from the reported 27 prediction page', async () => {
    const page = '408/prediction-27/operating-system/05-io-management.mdx';
    const source = doc(page);
    const section = source.slice(source.indexOf('标准公式为：'), source.indexOf('但是考试时一定要先检查公式'));
    expect(section).toContain('(n-1)');
    const html = await render(section, page);
    expect(html.match(/class="katex-display"/gu)).toHaveLength(2);
    expect(html).not.toContain('katex-error');
  });

  it('turns consecutive <Option> lines into a graded choice group', async () => {
    const html = await render(`<Question id="q1" type="single">

算法的基本特征不包括（ ）。

<Option>有穷性</Option>
<Option>确定性</Option>
<Option>可行性</Option>
<Option correct>可读性</Option>

<Solution>

可读性不是算法必须具备的基本特征。

</Solution>

</Question>`);

    expect(html).toContain('data-question-id="q1"');
    expect(html).toMatch(/data-question-revision="[0-9a-f]{8}"/u);
    expect(html).toContain('>1</span>');
    expect(html).toContain('data-attempt-result="idle"');
    expect(html.match(/data-exam-choice-option=""/gu)).toHaveLength(4);
    expect(html.match(/aria-checked="false"/gu)).toHaveLength(4);
    expect(html).toContain('>D</span>');
    expect(html).not.toContain('可读性不是算法必须具备');
  });

  it('renders a blank question with inputs inside the stem', async () => {
    const html = await render(`<Question id="q2" type="blank">

TCP 位于 <Blank answer="传输层" />，建立连接需要 <Blank answer="3" /> 次握手。

<Solution>

三次握手。

</Solution>

</Question>`);

    expect(html.match(/data-question-blank=""/gu)).toHaveLength(2);
    expect(html).toContain('aria-label="第 2 空"');
    expect(html).toContain('提交答案');
  });

  it('allows submitting a question even when no reference solution is authored', async () => {
    const html = await render('<Question id="no-solution" type="blank">结果为 <Blank answer="3" />。</Question>');
    expect(html).toContain('提交答案');
    expect(html).not.toContain('查看解答');
    expect(html).toContain('id="question-no-solution"');
  });

  it('renders migrated 408 and mathematics documents', async () => {
    const mock = await render(doc('408/mock/01-数据结构/01-绪论.mdx'));
    expect(mock.match(/data-question-type="single"/gu)?.length).toBeGreaterThan(5);
    expect(mock).not.toContain('<Option');

    const math = await render(doc('math/core-questions/01-高等数学/01-模块一-函数、极限与连续/02-第二节-极限的基本性质.mdx'));
    expect(math).toContain('data-question-type="boolean"');
    expect(math).toContain('data-question-type="single"');
    expect(math).toContain('katex');


  });
});
