import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import './network.css';
const labels = { customers: '客户', specs: '产品规格', experiments: '试验' };
type Kind = keyof typeof labels;
type Entry = { id: string; kind: Kind; label: string; total: number };
type Source = {
  id: string;
  title: string;
  number: number;
  created: string;
  quote: string;
  review: 'pending' | 'confirmed' | 'excluded';
};
type Detail = Entry & { note: string; sources: Source[]; related: Entry[] };
function request<T>(input: object) {
  return window.desk!.assistant('network', input) as Promise<T>;
}
export function SourceLinks({ resource, open }: { resource: string; open: (id: string) => void }) {
  const links = useQuery({
    queryKey: ['network', 'source', resource],
    queryFn: () => request<(Entry & Source)[]>({ resource }),
    enabled: !!window.desk?.assistant,
  });
  if (!links.data?.length) return null;
  return (
    <div className="source-links">
      <p className="block-title">关联业务档案</p>
      {links.data.map((item) => (
        <button className="btn btn-small" key={item.id + item.quote} onClick={() => open(item.id)}>
          {labels[item.kind]} · {item.label}{' '}
          {item.review === 'excluded' ? '已排除' : item.review === 'confirmed' ? '✓' : '待核对'} ↗
        </button>
      ))}
    </div>
  );
}
export function Network({
  initial,
  close,
  openSource,
  startTrial,
  openTrial,
  visits,
}: {
  initial: string;
  close: () => void;
  openSource: (id: string) => void;
  openTrial: (id: number) => void;
  visits: (customer: string, create: boolean) => void;
  startTrial: (seed: { dossier: string; customer?: string; name?: string; spec?: string }) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, search] = useState(''),
    [kind, filter] = useState(''),
    [id, select] = useState(initial);
  const [note, write] = useState<string | null>(null),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ['network', 'list', query, kind],
    queryFn: () => request<Entry[]>({ query, kind }),
  });
  const entry = useQuery({
    queryKey: ['network', 'detail', id],
    queryFn: () => request<Detail>({ id }),
    enabled: !!id,
  });
  const data = entry.data;
  const trials = useQuery({
    queryKey: ['trials'],
    queryFn: () =>
      window.desk!.assistant('trials', { action: 'list' }) as Promise<
        { id: number; name: string; status: string; dossier: string }[]
      >,
    enabled: !!id,
  });
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const leave = () =>
    !busy && (note === null || note === data?.note || confirm('放弃未保存的备注？'));
  function go(next: string) {
    if (leave()) {
      select(next);
      write(null);
      fail('');
    }
  }
  async function update(change: object) {
    wait(true);
    fail('');
    try {
      const result = await request<Detail>({ id, ...change });
      client.setQueryData(['network', 'detail', id], result);
      if ('note' in change) write(null);
      await client.invalidateQueries({ queryKey: ['network'] });
    } catch {
      fail('保存失败，请重试');
    } finally {
      wait(false);
    }
  }
  return (
    <dialog
      className="dossiers"
      ref={dialog}
      aria-label="工程知识网络"
      onCancel={(e) => {
        e.preventDefault();
        if (leave()) close();
      }}
    >
      <header>
        <b>工程知识网络</b>
        <small>本地业务档案</small>
        <button
          className="btn"
          onClick={() => {
            if (leave()) close();
          }}
        >
          关闭 ×
        </button>
      </header>
      <div className="dossier-grid">
        <section>
          <input
            aria-label="查找业务档案"
            placeholder="名称、规格、来源文件或备注"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <nav>
            {Object.entries({ '': '全部', ...labels }).map(([key, label]) => (
              <button key={key} aria-pressed={kind === key} onClick={() => filter(key)}>
                {label}
              </button>
            ))}
          </nav>
          {list.isError
            ? '读取失败'
            : list.isPending
              ? '正在读取…'
              : !list.data.length
                ? '未找到档案。可先在智能收件箱分析文件。'
                : list.data.slice(0, 200).map((item) => (
                    <button
                      key={item.id}
                      className="dossier-row"
                      aria-pressed={item.id === id}
                      onClick={() => go(item.id)}
                    >
                      <small>
                        {labels[item.kind]} · {item.total} 份资料
                      </small>
                      <strong>{item.label}</strong>
                    </button>
                  ))}
          {(list.data?.length ?? 0) > 200 && (
            <small>仅显示最近 200 项，请输入关键词缩小范围。</small>
          )}
        </section>
        <section key={id}>
          {!data ? (
            <p>
              {entry.isError
                ? '读取失败'
                : id
                  ? '正在读取…'
                  : '选择左侧档案，查看来源资料和共同出现的客户、规格、试验。'}
            </p>
          ) : (
            <>
              <small>{labels[data.kind]}档案</small>
              <h2>{data.label}</h2>
              {data.kind === 'customers' && (
                <>
                  <button
                    className="btn"
                    onClick={() => {
                      if (leave()) visits(data.label, true);
                    }}
                  >
                    登记拜访
                  </button>
                  <button
                    className="btn"
                    onClick={() => {
                      if (leave()) visits(data.label, false);
                    }}
                  >
                    查工作记录
                  </button>
                </>
              )}
              <button
                className="btn"
                disabled={busy || !data.sources.some((s) => s.review !== 'excluded')}
                onClick={() => {
                  if (leave())
                    startTrial({
                      dossier: id,
                      [{ customers: 'customer', specs: 'spec', experiments: 'name' }[data.kind]]:
                        data.label,
                    });
                }}
              >
                从此档案登记试验
              </button>
              {trials.data
                ?.filter((t) => t.dossier === id)
                .map((t) => (
                  <div key={t.id}>
                    <button
                      className="open-source"
                      onClick={() => {
                        if (leave()) openTrial(t.id);
                      }}
                    >
                      T-{String(t.id).padStart(3, '0')} · {t.name} · {t.status} ↗
                    </button>
                  </div>
                ))}
              <textarea
                aria-label="档案备注"
                maxLength={4000}
                value={note ?? data.note}
                placeholder="记录已确认的需求、改善目标或试验结论…"
                onChange={(e) => write(e.target.value)}
              />
              <button
                className="btn"
                disabled={busy || note === null || note === data.note}
                onClick={() => void update({ note })}
              >
                保存备注
              </button>
              {error && <p role="alert">{error}</p>}
              <h3>相关档案</h3>
              <p>按共同出现的资料份数排列。共现只提供线索，不能证明客户归属或试验结论。</p>
              {data.related.length ? (
                data.related.map((item) => (
                  <button key={item.id} className="neighbor" onClick={() => go(item.id)}>
                    {labels[item.kind]} · {item.label}　{item.total} 份 ↗
                  </button>
                ))
              ) : (
                <small>暂未找到其他关联档案</small>
              )}
              <h3>来源与核对</h3>
              {data.sources.map((s) => (
                <article key={s.id + s.quote}>
                  <button
                    className="open-source"
                    onClick={() => {
                      if (leave()) openSource(s.id);
                    }}
                  >
                    D-{String(s.number).padStart(3, '0')}　{s.title} ↗
                  </button>
                  <small>入库于 {new Date(s.created).toLocaleDateString()}</small>
                  <p>“{s.quote}”</p>
                  {Object.entries({
                    pending: '待核对',
                    confirmed: '已确认',
                    excluded: '已排除',
                  }).map(([review, label]) => (
                    <button
                      key={review}
                      disabled={busy}
                      aria-pressed={review === s.review}
                      onClick={() => void update({ resource: s.id, quote: s.quote, review })}
                    >
                      {label}
                    </button>
                  ))}
                </article>
              ))}
            </>
          )}
        </section>
      </div>
    </dialog>
  );
}
