import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
export type Entry = {
  id: number;
  turn: number;
  created: string;
  topic: string;
  quote: string;
  kind: string;
};
type Row = { id: number; created: string; prompt: string; answer: string };
type Hit = { topic: string; hits: number };
export function journal<T>(op: string, data: object = {}) {
  return window.desk!.assistant('journal', { op, ...data }) as Promise<T>;
}
export function useBrief() {
  return useQuery({
    queryKey: ['journal', 'brief'],
    queryFn: () => journal<Hit[]>('brief'),
    refetchInterval: 60000,
    refetchIntervalInBackground: true,
  });
}
export function Journal({
  start,
  attach,
  removed,
}: {
  start: string;
  attach: (s: string) => void;
  removed: (id: number) => void;
}) {
  const [search, filter] = useState(start),
    [mode, change] = useState('工作记忆'),
    [error, fail] = useState('');
  const [editing, edit] = useState<Entry>(),
    [source, view] = useState<Row>(),
    [versions, setVersions] = useState<Entry[]>([]);
  const client = useQueryClient();
  const history = mode === '对话存档',
    query = mode === '个人方法论' ? '方法论' : search;
  const records = useQuery({
    queryKey: ['journal', 'list', query],
    queryFn: () => journal<Entry[]>('list', { query }),
    enabled: !history,
  });
  const turns = useQuery({
    queryKey: ['journal', 'history', query],
    queryFn: () => journal<Row[]>('history', { query }),
    enabled: history,
  });
  const entries = (records.data ?? []).filter((e) => mode !== '个人方法论' || e.kind === '方法论');
  async function perform(fn: () => Promise<void>) {
    fail('');
    try {
      await fn();
    } catch {
      fail('操作失败，请刷新后重试。');
    }
  }
  async function save(e: Entry) {
    await journal('revise', e);
    edit(undefined);
    await client.invalidateQueries({ queryKey: ['journal'] });
  }
  function quote(e: Entry) {
    return e.created.slice(0, 10) + ' · ' + e.topic + '（' + e.kind + '，用户原话）' + e.quote;
  }
  function original(t: Row) {
    return (
      <>
        <p>{t.prompt}</p>
        <small>助手回复</small>
        <p>{t.answer}</p>
        <button onClick={() => attach(t.prompt)}>加入对话</button>
        <button
          onClick={() => {
            if (
              confirm(
                '从本地存档永久删除这一轮和它的所有自动记忆？当前会话中的消息和已保存的台账仍会保留。',
              )
            )
              void perform(async () => {
                await journal('delete', { id: t.id });
                removed(t.id);
                view(undefined);
                await client.invalidateQueries({ queryKey: ['journal'] });
              });
          }}
        >
          删除本轮存档
        </button>
      </>
    );
  }
  return (
    <section className="journal">
      {['工作记忆', '个人方法论', '对话存档'].map((m) => (
        <button
          key={m}
          aria-pressed={mode === m}
          onClick={() => {
            change(m);
            view(undefined);
            edit(undefined);
            filter('');
          }}
        >
          {m}
        </button>
      ))}
      <p>
        {history
          ? '最近 50 条匹配对话，按原话或回复搜索。'
          : '按时间倒序显示最多 100 条。归类可修订，原话保留。'}
      </p>
      {mode !== '个人方法论' && (
        <input
          type="search"
          placeholder="搜索客户、规格或关键词"
          maxLength={100}
          value={search}
          onChange={(e) => {
            filter(e.target.value);
            view(undefined);
            edit(undefined);
          }}
        />
      )}
      {(error || records.isError || turns.isError) && <p role="alert">{error || '读取失败'}</p>}
      {history ? (
        turns.data?.length ? (
          turns.data.map((t) => (
            <details key={t.id}>
              <summary>
                {new Date(t.created).toLocaleString()}　{t.prompt.slice(0, 60)}
              </summary>
              {original(t)}
            </details>
          ))
        ) : (
          <p>暂无匹配对话</p>
        )
      ) : (
        <>
          {entries.length > 1 && search && (
            <button onClick={() => attach(entries.slice(0, 10).map(quote).join('\n'))}>
              将前 {Math.min(entries.length, 10)} 条加入对话分析
            </button>
          )}
          {!entries.length && (
            <p>
              {mode === '个人方法论'
                ? '将工作记忆中的经验纳入这里，逐步积累你的工程方法。'
                : '暂无匹配记忆'}
            </p>
          )}
          {entries.map((e) => (
            <article key={e.id}>
              <small>
                {new Date(e.created).toLocaleString()}　{e.kind}
              </small>
              <button
                onClick={() => {
                  change('工作记忆');
                  filter(e.topic);
                }}
              >
                {e.topic}
              </button>
              <p>{e.quote}</p>
              <button
                onClick={() =>
                  void perform(async () => {
                    view(
                      source?.id === e.turn
                        ? undefined
                        : await journal<Row>('source', { id: e.turn }),
                    );
                  })
                }
              >
                原对话
              </button>
              <button onClick={() => attach(quote(e))}>加入对话</button>
              <button
                onClick={() =>
                  void perform(async () => {
                    setVersions(await journal<Entry[]>('versions', { id: e.id }));
                    edit(e);
                  })
                }
              >
                修订归属
              </button>
              {e.kind === '经验' && (
                <button onClick={() => void perform(() => save({ ...e, kind: '方法论' }))}>
                  纳入个人方法论
                </button>
              )}
              {editing?.id === e.id && (
                <div>
                  <input
                    aria-label="主题"
                    value={editing.topic}
                    maxLength={60}
                    onChange={(ev) => edit({ ...editing, topic: ev.target.value })}
                  />
                  <select
                    aria-label="类型"
                    value={editing.kind}
                    onChange={(ev) => edit({ ...editing, kind: ev.target.value })}
                  >
                    {['试验观察', '客户反馈', '假设', '待办', '经验', '想法', '修正', '方法论'].map(
                      (k) => (
                        <option key={k}>{k}</option>
                      ),
                    )}
                  </select>
                  <button onClick={() => void perform(() => save(editing))}>保存修订</button>
                  <button onClick={() => edit(undefined)}>取消</button>
                  {versions.map((v, i) => (
                    <p key={i}>
                      {new Date(v.created).toLocaleString()} · {v.kind} · {v.topic}
                    </p>
                  ))}
                </div>
              )}
              {source?.id === e.turn && <blockquote>{original(source)}</blockquote>}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
