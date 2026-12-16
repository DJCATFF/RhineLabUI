import { useState, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TrialStart } from './Trials';
import './work.css';

type Kind = 'V' | 'F' | 'B';
type Fields = Record<string, string>;
type Item = { code: string; kind: Kind; version: number; updated: string; data: Fields };
type Book = {
  alerts: boolean;
  definitions: Record<
    Kind,
    { name: string; fields: Fields; required: string[]; stages?: string[] }
  >;
  items: Item[];
  today: string;
};
type Trial = {
  id: number;
  name: string;
  status: string;
  due: string;
  customer: string;
  origin?: string;
  spec: string;
  project: string;
  progress: string;
  result: string;
  next: string;
  updated: string;
};
export type Start = { code?: string; kind?: Kind; seed?: Fields; customer?: string };
function call<T>(input: object) {
  return window.desk!.assistant('work', input) as Promise<T>;
}
export function useBook() {
  return useQuery({
    queryKey: ['work'],
    queryFn: () => call<Book>({ action: 'list' }),
    enabled: !!window.desk?.assistant,
    refetchInterval: 60000,
  });
}
function trialCode(t: Trial) {
  return 'T-' + String(t.id).padStart(3, '0');
}
function day(s: string) {
  const d = new Date(s);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
function title(r: Item) {
  return (
    r.data.title ||
    [r.data.customer, r.data.contact].filter(Boolean).join(' · ') ||
    r.data.body?.slice(0, 50) ||
    '拜访记录'
  );
}
function due(r: Item) {
  const d = r.data;
  if (r.kind === 'F' && !['已完成', '已取消'].includes(d.status)) return d.due;
  return d.status === '已排期' ? d.date : '';
}
function agenda(book: Book, trials: Trial[]) {
  return [
    ...book.items.map((r) => ({
      code: r.code,
      title: title(r),
      due: due(r),
      customer: r.data.customer,
    })),
    ...trials
      .filter((t) => !['已完成', '已终止'].includes(t.status))
      .map((t) => ({ code: trialCode(t), title: t.name, due: t.due, customer: t.customer })),
  ]
    .filter((x) => x.due)
    .sort((a, b) => a.due.localeCompare(b.due));
}
export function useSchedule() {
  const book = useBook();
  const trials = useQuery({
    queryKey: ['trials'],
    queryFn: () => window.desk!.assistant('trials', { action: 'list' }) as Promise<Trial[]>,
    enabled: !!window.desk?.assistant,
  });
  const tasks = book.data ? agenda(book.data, trials.data ?? []) : [];
  return {
    book,
    trials: trials.data ?? [],
    tasks,
    count: tasks.filter((t) => t.due <= book.data!.today).length,
  };
}
export function Work({
  start,
  close,
  trial,
  source,
}: {
  start: Start;
  close: () => void;
  trial: (s: TrialStart) => void;
  source: (id: string) => void;
}) {
  const { book, trials, tasks } = useSchedule();
  const ref = useRef<HTMLDialogElement>(null),
    panel = useRef<HTMLElement>(null);
  const [filter, tab] = useState(start.customer ? '全部' : '日程'),
    [q, search] = useState(start.customer ?? '');
  const [code, select] = useState(start.code ?? ''),
    [kind, type] = useState<Kind | undefined>(start.kind);
  const [draft, edit] = useState<Fields>(start.seed ?? {}),
    [version, setVersion] = useState<number>();
  const [dirty, mark] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const [week, setWeek] = useState('');
  const client = useQueryClient();
  const history = useQuery({
    queryKey: ['work', 'history', code],
    queryFn: () => call<Item[]>({ action: 'history', code }),
    enabled: !!code,
  });
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => {
    panel.current?.scrollTo(0, 0);
  }, [code, kind, filter]);
  const leave = () => !busy && (!dirty || confirm('放弃未保存的修改？'));
  function go(id = '', next?: Kind, seed: Fields = {}, revision?: number) {
    if (!leave()) return;
    if (id.startsWith('T-')) {
      trial({ id: Number(id.slice(2)) });
      return;
    }
    select(id);
    type(next);
    edit(seed);
    setVersion(revision);
    mark(false);
    fail('');
  }
  async function save() {
    wait(true);
    fail('');
    try {
      const r = await call<Item>({
        action: 'save',
        kind,
        code: code || undefined,
        version,
        data: { status: form?.stages?.[0] || '', date: kind === 'V' ? today : '', ...draft },
      });
      client.setQueryData(['work', 'history', r.code], [r, ...(history.data ?? [])]);
      await client.invalidateQueries({ queryKey: ['work'], exact: true });
      select(r.code);
      tab('全部');
      search('');
      type(undefined);
      mark(false);
    } catch (e) {
      fail(String(e).split('Error: ').pop()!);
    } finally {
      wait(false);
    }
  }
  async function openDoc(document: string) {
    try {
      source((await call<{ id: string }>({ action: 'source', code: document })).id);
    } catch {
      fail('资料已移除或无法打开');
    }
  }
  const monday = new Date(
    (week || book.data?.today || day(new Date().toISOString())) + 'T12:00:00',
  );
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(sunday.getDate() + 6);
  const from = day(monday.toISOString()),
    to = day(sunday.toISOString());
  const snapshots = useQuery({
    queryKey: ['work', 'week', from, to],
    queryFn: () => call<{ items: Item[]; trials: Trial[] }>({ action: 'week', from, to }),
    enabled: filter === '周报',
    staleTime: 0,
  });
  const b = book.data;
  if (!b)
    return (
      <dialog ref={ref} className="dossiers">
        <button className="btn" onClick={close}>
          关闭
        </button>
        {book.isError ? '读取失败' : '读取中…'}
      </dialog>
    );
  const { definitions: defs, items, today } = b;
  const row = history.data?.[0];
  const form = kind ? defs[kind] : undefined;
  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const visible = items
    .filter(
      (r) =>
        (filter === '全部' || filter === r.kind) &&
        match([r.code, ...Object.values(r.data)].join(' ')),
    )
    .sort((a, b) =>
      (b.data.date || b.data.due || '').localeCompare(a.data.date || a.data.due || ''),
    );
  const people = [
    ...new Set(
      [...items, ...trials.map((t) => ({ data: t }))].map((r) => r.data.customer).filter(Boolean),
    ),
  ];
  const within = (s: string) => s >= from && s <= to;
  function body(r: Item) {
    return Object.entries({
      ...defs[r.kind].fields,
      visit: '关联拜访',
      trial: '关联试验',
      document: '来源资料',
    })
      .filter(([k]) => r.data[k])
      .map(([k, l]) => l + ' · ' + r.data[k])
      .join('\n');
  }
  const report = [
    'FAE 工作周报　' + from + ' — ' + to,
    ...(['V', 'F', 'B'] as Kind[]).flatMap((k) => [
      '\n' + defs[k].name,
      ...(k === 'F' ? (snapshots.data?.items ?? []) : items)
        .filter(
          (r) =>
            r.kind === k &&
            within(k === 'F' ? day(r.updated) : r.data.date || day(r.updated)) &&
            match(Object.values(r.data).join(' ')),
        )
        .map((r) => r.code + '　' + body(r)),
    ]),
    '\n试验更新',
    ...(snapshots.data?.trials ?? [])
      .filter(
        (t) => within(day(t.updated)) && match([t.customer, t.project, t.spec, t.name].join(' ')),
      )
      .map((t) =>
        [
          trialCode(t),
          t.customer,
          t.project,
          t.name,
          t.spec,
          t.status,
          t.progress,
          t.result,
          t.next,
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    '\n当前未结事项',
    ...tasks
      .filter((t) => match([t.title, t.customer].join(' ')))
      .map((t) => [t.due, t.code, t.customer, t.title].join('　')),
  ].join('\n');
  const currentTasks = tasks.filter((t) => match([t.code, t.customer, t.title, t.due].join(' ')));
  const undated = b.items.filter(
    (r) =>
      r.kind === 'F' &&
      !r.data.due &&
      !['已完成', '已取消'].includes(r.data.status) &&
      match([r.code, r.data.customer, title(r)].join(' ')),
  );
  function copy(text: string) {
    navigator.clipboard
      .writeText(text)
      .then(() => fail('已复制到剪贴板'))
      .catch(() => fail('复制失败，请选中文字复制'));
  }
  return (
    <dialog
      ref={ref}
      className="dossiers trials work"
      aria-label="FAE 工作记录"
      onCancel={(e) => {
        e.preventDefault();
        if (leave()) close();
      }}
    >
      <header>
        <b>FAE 工作记录</b>
        <small>
          {today}　逾期 {tasks.filter((t) => t.due < today).length}　今日到期{' '}
          {tasks.filter((t) => t.due === today).length}
        </small>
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
          <div className="create-work">
            {(['V', 'F', 'B'] as Kind[]).map((k) => (
              <button
                className="btn"
                key={k}
                onClick={() => go('', k, { customer: start.customer || '' })}
              >
                ＋ {defs[k].name}
              </button>
            ))}
          </div>
          <input
            placeholder="客户、对象、规格、主题或编号"
            aria-label="搜索工作记录"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          <nav>
            {['日程', '全部', 'V', 'F', 'B', '周报'].map((k) => (
              <button
                key={k}
                aria-pressed={filter === k}
                onClick={() => {
                  if (leave()) {
                    mark(false);
                    select('');
                    type(undefined);
                    tab(k);
                    fail('');
                  }
                }}
              >
                {defs[k as Kind]?.name || k}
              </button>
            ))}
          </nav>
          {filter === '日程' ? (
            <>
              <label>
                <input
                  style={{ width: 'auto' }}
                  type="checkbox"
                  checked={b.alerts}
                  onChange={async (e) => {
                    try {
                      await call({ action: e.target.checked ? 'enableAlerts' : 'disableAlerts' });
                      await book.refetch();
                    } catch {
                      fail('提醒设置未保存');
                    }
                  }}
                />{' '}
                运行期间每日 8 点后提醒到期事项
              </label>
              {currentTasks.map((t) => (
                <button
                  className="dossier-row"
                  key={t.code}
                  onClick={() => go(t.code)}
                  aria-pressed={code === t.code}
                >
                  <small className={t.due < today ? 'late' : ''}>
                    {t.due} · {t.due < today ? '已逾期' : t.due === today ? '今日到期' : '待办'} ·{' '}
                    {t.code}
                  </small>
                  <strong>{t.title}</strong>
                  <small>{t.customer}</small>
                </button>
              ))}
              {undated.map((r) => (
                <button
                  key={r.code}
                  className="dossier-row"
                  onClick={() => go(r.code)}
                  aria-pressed={code === r.code}
                >
                  <small>未定期限 · {r.code}</small>
                  <strong>{title(r)}</strong>
                  <small>{r.data.customer}</small>
                </button>
              ))}
              {!currentTasks.length && !undated.length && '暂无待办'}
            </>
          ) : filter === '周报' ? (
            <>
              <label>
                选择周内任意日期
                <input
                  type="date"
                  value={week || today}
                  onChange={(e) => setWeek(e.target.value)}
                />
              </label>
              <p>按拜访与宣导日期、跟进与试验当周最后一版汇总，附当前未结事项。可按客户筛选。</p>
            </>
          ) : (
            <>
              {visible.map((r) => (
                <button
                  className="dossier-row"
                  key={r.code}
                  aria-pressed={r.code === code}
                  onClick={() => go(r.code)}
                >
                  <small>
                    {r.code} · {r.data.date || r.data.due}　{r.data.status}
                  </small>
                  <strong>{title(r)}</strong>
                  <small>{r.kind === 'V' ? r.data.need : r.data.customer || r.data.contact}</small>
                </button>
              ))}
              {!visible.length && '暂无匹配记录'}
            </>
          )}
        </section>
        <section ref={panel}>
          {kind && form ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <h2>
                {code ? '编辑' : '新增'}
                {form.name}
              </h2>
              <datalist id="work-customers">
                {people.map((c) => (
                  <option value={c} key={c} />
                ))}
              </datalist>
              <div className="trial-fields">
                {Object.entries(form.fields).map(([k, label]) => {
                  const required = form.required.includes(k);
                  const props = {
                    disabled: busy,
                    required,
                    'aria-label': label,
                    value:
                      draft[k] ??
                      (k === 'status'
                        ? form.stages?.[0]
                        : k === 'date' && kind === 'V'
                          ? today
                          : ''),
                    onChange: (e: { target: { value: string } }) => {
                      mark(true);
                      edit({ ...draft, [k]: e.target.value });
                    },
                  };
                  const long = [
                    'body',
                    'feedback',
                    'need',
                    'promise',
                    'current',
                    'future',
                    'gap',
                    'plan',
                  ].includes(k);
                  return (
                    <label className={long ? 'wide' : ''} key={k}>
                      {label}
                      {required ? ' *' : ''}
                      {k === 'status' ? (
                        <select {...props}>
                          {form.stages?.map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      ) : long ? (
                        <textarea
                          {...props}
                          maxLength={['body', 'feedback'].includes(k) ? 10000 : 2000}
                        />
                      ) : (
                        <input
                          {...props}
                          maxLength={2000}
                          list={k === 'customer' ? 'work-customers' : undefined}
                          type={['date', 'due'].includes(k) ? 'date' : 'text'}
                        />
                      )}
                    </label>
                  );
                })}
                {kind === 'F' && (
                  <label>
                    关联拜访
                    <select
                      aria-label="关联拜访"
                      value={draft.visit || ''}
                      onChange={(e) => {
                        const visit = e.target.value;
                        const d = items.find((r) => r.code === visit)?.data;
                        mark(true);
                        edit({ ...draft, visit, customer: d?.customer ?? draft.customer });
                      }}
                    >
                      <option value="">无</option>
                      {items
                        .filter((r) => r.kind === 'V')
                        .map((r) => (
                          <option key={r.code} value={r.code}>
                            {r.code} · {title(r)} · {r.data.date}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <label>
                  关联试验
                  <select
                    aria-label="关联试验"
                    value={draft.trial || ''}
                    onChange={(e) => {
                      mark(true);
                      edit({ ...draft, trial: e.target.value });
                    }}
                  >
                    <option value="">无</option>
                    {trials.map((t) => (
                      <option key={t.id} value={trialCode(t)}>
                        {trialCode(t)} · {t.customer} · {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  来源资料编号
                  <input
                    aria-label="来源资料编号"
                    placeholder="D-001"
                    value={draft.document || ''}
                    onChange={(e) => {
                      mark(true);
                      edit({ ...draft, document: e.target.value });
                    }}
                  />
                </label>
              </div>
              <button disabled={busy} className="btn">
                保存{form.name}
              </button>{' '}
              <button className="btn" type="button" onClick={() => go(code)}>
                取消
              </button>
            </form>
          ) : row && code ? (
            <>
              <small>
                {row.code} · {defs[row.kind].name} · 第 {row.version} 版
              </small>
              <h2>{title(row)}</h2>
              <div className="create-work">
                <button className="btn" onClick={() => go(code, row.kind, row.data, row.version)}>
                  编辑记录
                </button>
                {row.kind === 'V' && (
                  <button
                    className="btn"
                    onClick={() =>
                      go('', 'F', {
                        visit: code,
                        customer: row.data.customer,
                        title: row.data.promise.slice(0, 120),
                        project: row.data.project,
                        spec: row.data.spec,
                        body: row.data.need,
                        trial: row.data.trial,
                      })
                    }
                  >
                    新增跟进
                  </button>
                )}
                <button
                  className="btn"
                  onClick={() =>
                    trial({
                      seed: {
                        origin: code,
                        customer: row.data.customer || '',
                        project: row.data.project || row.data.title || '',
                        spec: row.data.spec,
                        target: row.data.need || row.data.body.slice(0, 2000),
                      },
                    })
                  }
                >
                  安排试验
                </button>
                <button className="btn" onClick={() => copy(body(row))}>
                  复制{defs[row.kind].name}
                </button>
              </div>
              <p className="work-text">{body(row)}</p>
              {row.data.document && (
                <button className="btn" onClick={() => void openDoc(row.data.document)}>
                  查看原资料 ↗
                </button>
              )}
              {row.data.visit && (
                <button className="btn" onClick={() => go(row.data.visit)}>
                  查看拜访 ↗
                </button>
              )}
              {items
                .filter((r) => r.data.visit === code)
                .map((r) => (
                  <button className="dossier-row" key={r.code} onClick={() => go(r.code)}>
                    {r.code} · {title(r)} · {r.data.status} ↗
                  </button>
                ))}
              {trials
                .filter((t) => t.origin === code || trialCode(t) === row.data.trial)
                .map((t) => (
                  <button className="dossier-row" key={t.id} onClick={() => go(trialCode(t))}>
                    {trialCode(t)} · {t.name} · {t.status} ↗
                  </button>
                ))}
              <h3>版本记录</h3>
              {history.data?.map((r) => (
                <details key={r.version}>
                  <summary>
                    第 {r.version} 版 · {new Date(r.updated).toLocaleString()}
                  </summary>
                  <p className="work-text">{body(r)}</p>
                </details>
              ))}
            </>
          ) : code ? (
            history.isPending ? (
              '正在读取…'
            ) : (
              '未找到记录'
            )
          ) : filter === '周报' ? (
            <>
              <button
                disabled={!snapshots.data || snapshots.isFetching || snapshots.isError}
                className="btn"
                onClick={() => copy(report)}
              >
                复制周报
              </button>
              <p className="work-text">
                {snapshots.isError ? '周报加载失败' : snapshots.isFetching ? '汇总中…' : report}
              </p>
            </>
          ) : (
            <>
              <h2>今天需要跟进什么？</h2>
              <p>按日期查看承诺、试验和宣导安排。点击记录查看详情，或从拜访纪要创建后续事项。</p>
              {currentTasks
                .filter((t) => t.due <= today)
                .map((t) => (
                  <article key={t.code}>
                    <small>
                      {t.customer} · {t.due}
                    </small>
                    <button className="open-source" onClick={() => go(t.code)}>
                      {t.title} ↗
                    </button>
                  </article>
                ))}
            </>
          )}
          {error && <p role="status">{error}</p>}
        </section>
      </div>
    </dialog>
  );
}
