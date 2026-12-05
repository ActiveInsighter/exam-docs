import katex from 'katex';
import type { ReactNode } from 'react';

// String props are not parsed as Markdown by MDX. Typeset their inline formulas
// on the server so documentation controls need no KaTeX client bundle.
export function formulaLabel(label: ReactNode): ReactNode {
  if (typeof label !== 'string' || !label.includes('$')) return label;
  return label.split(/(?<![\\$])(\$(?:\\.|[^\\$\r\n])+\$)(?!\$)/u).map((part, index) => {
    if (index % 2 === 0) return part;
    try {
      const html = katex.renderToString(part.slice(1, -1).trim(), {
        throwOnError: true,
        strict: 'ignore',
        trust: false,
      });
      return <span key={index} dangerouslySetInnerHTML={{ __html: html }} />;
    } catch {
      return part;
    }
  });
}
