import { describe, expect, it } from 'vitest';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMdx from 'remark-mdx';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { remarkQuestion, type QuestionNode } from '../lib/remark-question';
import { renderAndroidMarkdown, renderStaticMarkdown } from '../lib/markdown-export.mjs';

describe('Android Markdown export', () => {
  it('keeps math-core step bodies and display-math options as Markdown', async () => {
    const source = [
      '<Question id="math-step" type="single">', '',
      '求极限。', '',
      '<Option correct>', '', '$$', 'x=1', '$$', '', '</Option>',
      '<Solution>', '', '<Steps>', '  <Step>', '',
      '    ### 证明', '', '    正文 $x$。', '',
      '    - 一级', '      - 二级', '',
      '    $$', '    x=1', '    $$', '',
      '    ~~~text', '      preserve this indent', '    ~~~', '',
      '  </Step>', '</Steps>', '', '</Solution>', '', '</Question>',
    ].join('\n');
    const title = '极限';
    const sourcePath = 'math/core-questions/sample.mdx';
    const android = renderAndroidMarkdown(source, { title, sourcePath });
    const plain = await renderStaticMarkdown(source, { title, url: '/docs/math/core-questions/sample' });
    expect(android).toContain(':::step\n\n### 证明');
    expect(android.match(/revision="[a-f0-9]{8}"/u)?.[0]).toBe(
      renderAndroidMarkdown(source, { title }).match(/revision="[a-f0-9]{8}"/u)?.[0],
    );
    expect(plain).toContain('**A.**\n\n$$\nx=1\n$$');
    for (const output of [android, plain]) {
      expect(output).toContain('\n- 一级\n  - 二级\n');
      expect(output).toContain('\n~~~text\n  preserve this indent\n~~~\n');
      expect(output.match(/^\$\$$/gmu)).toHaveLength(4);
      expect(output).not.toMatch(/^ {4}### /mu);
    }
  });

  it('preserves formulas in non-core steps, labels and fill-in answers', async () => {
    const source = [
      '<Question id="mock-math" type="blank">', '',
      '求 <Blank answer="\\frac12" aliases={["0.5"]} kind="text" />。', '',
      '<Solution>', '', '<Steps>', '  <Step>', '',
      '    用 $0<x_n<1$。', '',
      '    $$', '    x=\\frac12', '    $$', '',
      '  </Step>', '</Steps>', '',
      '<Callout title="由 $1^\\infty$ 与 $0<x_n<1$ 判断">提示</Callout>',
      '', '</Solution>', '', '</Question>',
    ].join('\n');
    const title = '数学分类模拟题';
    const sourcePath = 'math/classified-mock-exams/sample.mdx';
    const android = renderAndroidMarkdown(source, { title, sourcePath });
    const plain = await renderStaticMarkdown(source, { title, url: '/docs/math/classified-mock-exams/sample' });
    for (const output of [android, plain]) {
      expect(output).toContain('\n用 $0<x_n<1$。');
      expect(output).toContain('\n$$\nx=\\frac12\n$$');
      expect(output).toContain('由 $1^\\infty$ 与 $0<x_n<1$ 判断');
      expect(output).toContain('**答案：** $\\frac12$（亦可：0.5）');
    }
    expect(android).toMatch(/revision="[a-f0-9]{8}"/u);
  });

  it('preserves authored Markdown and emits native containers for answers and callouts', async () => {
    const source = [
      '---', 'title: 练习', '---', '# 练习', '', '<Question id="q1" type="single">',
      '求 $x$。', '<Option correct>A 的内容</Option>', '<Solution>',
      '<Callout type="warn" title="检查条件">保留公式 $x^2$。</Callout>',
      '</Solution>', '</Question>', '', '~~~md', ':::warning code example', '~~~',
    ].join('\n');
    const result = renderAndroidMarkdown(source, { title: '练习' });
    expect(result).toMatch(/^# 练习\n/);
    expect(result.match(/^# 练习$/gm)).toHaveLength(1);
    expect(result).toMatch(/:::question \{id="q1" revision="[a-f0-9]{8}" type="single" number="1"\}/u);
    expect(result).toContain(':::option {label="A" correct="true"}');
    expect(result).toContain(':::solution 参考答案与解析\n\n**答案：** A');
    expect(result).toContain(':::warning 检查条件\n\n保留公式 $x^2$。');
    expect(result).toContain('~~~md\n:::warning code example\n~~~');

    const ai = await renderStaticMarkdown(source, { title: '练习', url: '/docs/exercise' });
    expect(ai).toContain('# 练习 (/docs/exercise)');
    expect(ai).toContain('**题目 ID：** q1');
    expect(ai).not.toContain(':::solution');
  });

  it('renders escaped set braces as math while preserving raw Android grading keys', async () => {
    const answer = String.raw`\{0,1,y-1\}`;
    const source = [
      '<Question id="set-answer" type="blank">',
      `求 <Blank answer="${answer}" aliases={["{0,1,y-1}"]} kind="text" />。`,
      '<Solution>', '', '用定义计算。', '', '</Solution>', '</Question>',
    ].join('\n');
    const android = renderAndroidMarkdown(source, { title: '集合' });
    const plain = await renderStaticMarkdown(source, { title: '集合', url: '/docs/set' });
    for (const output of [android, plain]) expect(output).toContain(`**答案：** $${answer}$（亦可：{0,1,y-1}）`);
    const keys = android.match(/blanks="((?:[^"\\]|\\.)*)"/u)?.[1];
    expect(keys).toBeDefined();
    expect(JSON.parse(keys!.replace(/\\(["\\])/gu, '$1'))).toEqual([
      { answer, aliases: ['{0,1,y-1}'], kind: 'text' },
    ]);
  });

  it('preserves the web revision for a versioned question', () => {
    const body = [
      '<Question id="shared" type="boolean" answer={true}>',
      '',
      '若 $0<x<n$，则 $x$ 小于 $n$。',
      '',
      '</Question>',
    ].join('\n');
    const tree = unified().use(remarkParse).use(remarkMdx).use(remarkGfm).use(remarkMath).parse(body) as QuestionNode;
    remarkQuestion()(tree, { value: body });
    const revision = tree.children?.[0]?.attributes?.find((item) => item.name === 'revision')?.value;
    expect(revision).toMatch(/^[a-f0-9]{8}$/u);
    expect(renderAndroidMarkdown('---\ntitle: 练习\n---\n' + body, { title: '练习' }))
      .toContain(`id="shared" revision="${revision}"`);
  });

  it('keeps comparisons and indented fences from swallowing component boundaries', () => {
    const source = [
      '若 $0<x<n$，则继续。',
      '',
      '<Callout type="info">保留说明</Callout>',
      '',
      '  ~~~md',
      '<Callout>保留代码示例</Callout>',
      '  ~~~',
    ].join('\n');
    const result = renderAndroidMarkdown(source, { title: '比较' });
    expect(result).toContain('若 $0<x<n$，则继续。');
    expect(result).toContain(':::info\n\n保留说明\n\n:::');
    expect(result).toContain('  ~~~md\n<Callout>保留代码示例</Callout>\n  ~~~');
  });

  it('keeps negative and plus-prefixed option text out of Markdown list syntax', () => {
    const source = [
      '<Question id="neg" type="single">',
      '取值范围是（ ）',
      '<Option>-128 ∼127</Option>',
      '<Option correct>-512 ∼511</Option>',
      '<Option>\\+ x/ y - zuv</Option>',
      '<Option>xyzu - v/ +</Option>',
      '<Solution>看符号位。</Solution>',
      '</Question>',
    ].join('\n');
    const result = renderAndroidMarkdown(source, { title: '符号' });
    // A hyphen glued to the digits stays literal; a hyphen followed by a space
    // would be parsed as a bullet list item by Markdown readers.
    expect(result).not.toMatch(/^-[ \t]+(?:\d|\\\+)/mu);
    expect(result).not.toMatch(/^\+[ \t]+\S/mu);
    expect(result).toContain('\n-128 ∼127\n');
    expect(result).toContain('\n-512 ∼511\n');
  });

  it('numbers every page from 1 without restarts or gaps', () => {
    const source = [
      '<Question id="a" type="single"><Option correct>甲</Option><Option>乙</Option><Solution>甲</Solution></Question>',
      '<Question id="b" type="single"><Option correct>甲</Option><Option>乙</Option><Solution>甲</Solution></Question>',
      '<Question id="c" type="single"><Option correct>甲</Option><Option>乙</Option><Solution>甲</Solution></Question>',
    ].join('\n\n');
    const result = renderAndroidMarkdown(source, { title: '编号' });
    const numbers = [...result.matchAll(/^:::question .*number="(\d+)"/gmu)].map((match) => Number(match[1]));
    expect(numbers).toEqual([1, 2, 3]);
  });

  it('exports Steps, Cards and Tabs for Android', () => {
    const source = [
      '<Steps><Step title="一">内容</Step></Steps>',
      '<Cards><Card icon="rocket" tone="info" title="卡片" description="说明" /></Cards>',
      '<CodeBlockTabs><CodeBlockTab value="npm">\n\n```bash\nnpm i\n```\n\n</CodeBlockTab></CodeBlockTabs>',
    ].join('\n\n');
    const result = renderAndroidMarkdown(source, { title: '组件' });
    expect(result).toContain(':::steps');
    expect(result).toContain(':::step 一');
    expect(result).toContain(':::cards');
    expect(result).toContain(':::card {icon="rocket" tone="info"} 卡片');
    expect(result).toContain(':::codetabs');
    expect(result).toContain(':::tab npm');
  });
  it('normalizes authored callouts and preserves solution diagrams and their captions', () => {
    const result = renderAndroidMarkdown([
      ':::tip[提示]', '先画图。', ':::', '',
      '<AlgoFigure src="/img/示意图 (1)" alt="二叉树" caption="遍历顺序" />',
    ].join('\n'), { title: '图示' });
    expect(result).toContain(':::tip 提示\n先画图。\n:::');
    expect(result).toContain('![二叉树](</img/示意图 (1).svg>)\n\n遍历顺序');
  });
  it('resolves relative document and card links using the published source path', () => {
    const result = renderAndroidMarkdown([
      '[导论](./导论/#例题)',
      '<Card title="导论" href="./导论/" />',
      '示例：`[导论](./导论/)`',
    ].join('\n\n'), {
      title: '目录',
      sourcePath: 'politics/classified-questions/marxism-principles/index.mdx',
    });
    expect(result).toContain('[导论](/docs/politics/classified-questions/marxism-principles/s-295feb10#例题)');
    expect(result).toContain('href="/docs/politics/classified-questions/marxism-principles/s-295feb10"');
    expect(result).toContain('`[导论](./导论/)`');
  });
  it('exports image markup, spaced math, and structured fill-in answers', () => {
    const source = [
      '<Question type="blank">',
      '若 $ f(x)$ 满足 $ 0<x<2 $，求 <Blank answer="\\frac{1}{2}" aliases={[\'0.5\', \'1/2\']} kind="math" />。',
      '<Solution><img src="/img/示意图 (1).svg" alt="图 &amp; 例" />',
      '![网页附图](https://cdn.example.test/figure.webp)',
      '<a href="/details"><img src="/images/chart.jpg" alt="缩略图" /></a></Solution>',
      '</Question>',
      '代码：`$ x $`',
      '~~~html', '<img src="/sample.png">', '~~~',
    ].join('\n');
    const result = renderAndroidMarkdown(source, { title: '图片和公式' });
    expect(result).toContain('若 $f(x)$ 满足 $0<x<2$');
    expect(result).toContain('![图 & 例](</img/示意图 (1).svg>)');
    expect(result).toContain('![网页附图](https://cdn.example.test/figure.webp)');
    expect(result).toContain('[![缩略图](</images/chart.jpg>)](</details>)');
    expect(result).toContain('`$ x $`');
    expect(result).toContain('~~~html\n<img src="/sample.png">\n~~~');
    const blanks = /^:::question .*blanks="((?:[^"\\]|\\.)*)"/m.exec(result)?.[1];
    expect(blanks).toBeDefined();
    expect(JSON.parse(blanks!.replace(/\\(["\\])/g, '$1')))
      .toEqual([{ answer: '\\frac{1}{2}', aliases: ['0.5', '1/2'], kind: 'math' }]);
  });
});
