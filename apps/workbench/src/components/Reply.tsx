import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import math from 'remark-math';
import katex from 'rehype-katex';
import 'katex/dist/katex.min.css';

export default function Reply({
  text,
  sources,
  visit,
}: {
  text: string;
  sources: { code: string; title: string }[];
  visit: (code: string) => void;
}) {
  const marked = text.replace(/\[([DTVFB]-\d+)\](?!\()/g, (ref, code) =>
    sources.some((s) => s.code === code) ? '[' + code + '](#' + code + ')' : ref,
  );
  return (
    <div className="reply">
      <Markdown
        skipHtml
        remarkPlugins={[gfm, math]}
        rehypePlugins={[[katex, { trust: false, maxExpand: 200, maxSize: 10, output: 'mathml' }]]}
        components={{
          img: () => null,
          a: ({ href, children }) => {
            const s = sources.find((s) => href === '#' + s.code && children === s.code);
            return s ? (
              <button className="citation" title={s.title} onClick={() => visit(s.code)}>
                [{s.code}]
              </button>
            ) : (
              <span>{children}</span>
            );
          },
        }}
      >
        {marked}
      </Markdown>
    </div>
  );
}
